const API = "/api";
const LEGACY_KEY = "biztrackData_v1";
const MIGRATION_KEY = "biztrackSQLiteMigration_v1";

let data = {
    profile: { name: "", owner: "", tagline: "" },
    revenue: [],
    expenses: [],
    fees: [],
    supplies: []
};

let charts = {};
const $ = id => document.getElementById(id);

function dateToday() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function money(amount) {
    return "₱" + Number(amount || 0).toLocaleString("en-PH", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function safe(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
}

function sum(items) {
    return items.reduce((total, item) => total + Number(item.amount || 0), 0);
}

async function api(url, options = {}) {
    const response = await fetch(`${API}${url}`, {
        ...options,
        headers: {
            "Content-Type": "application/json",
            ...(options.headers || {})
        }
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || `Request failed (${response.status})`);
    return result;
}

async function loadData() {
    const [profile, revenue, expenses, fees, supplies] = await Promise.all([
        api("/profile"),
        api("/revenue"),
        api("/expenses"),
        api("/fees"),
        api("/supplies")
    ]);

    data.profile = profile || { name: "", owner: "", tagline: "" };
    data.revenue = revenue.map(item => ({
        ...item, desc: item.description || ""
    }));
    data.expenses = expenses.map(item => ({
        ...item, desc: item.description || ""
    }));
    data.fees = fees;
    data.supplies = supplies.map(item => ({
        ...item, qty: item.quantity, min: item.minimum
    }));
}

/* Move records from the old browser storage into SQLite once, if present. */
async function migrateOldBrowserData() {
    if (localStorage.getItem(MIGRATION_KEY)) return;

    const raw = localStorage.getItem(LEGACY_KEY);
    if (!raw) {
        localStorage.setItem(MIGRATION_KEY, "done");
        return;
    }

    const old = JSON.parse(raw);
    if (old.profile) {
        await api("/profile", {
            method: "PUT",
            body: JSON.stringify({
                name: old.profile.name || "",
                owner: old.profile.owner || "",
                tagline: old.profile.tagline || ""
            })
        });
    }

    for (const item of (old.revenue || [])) {
        await api("/revenue", { method: "POST", body: JSON.stringify(item) });
    }
    for (const item of (old.expenses || [])) {
        await api("/expenses", { method: "POST", body: JSON.stringify(item) });
    }
    for (const item of (old.fees || [])) {
        await api("/fees", { method: "POST", body: JSON.stringify(item) });
    }
    for (const item of (old.supplies || [])) {
        await api("/supplies", { method: "POST", body: JSON.stringify({
            name: item.name, qty: Number(item.qty), min: Number(item.min), unit: item.unit || ""
        }) });
    }

    localStorage.setItem(MIGRATION_KEY, "done");
    console.log("Old BizTrack browser records migrated to SQLite.");
}

async function refresh() {
    await loadData();
    render();
}

function showError(error) {
    console.error(error);
    alert(error.message || "Something went wrong. Please try again.");
}

async function saveProfile(event) {
    event.preventDefault();
    try {
        await api("/profile", {
            method: "PUT",
            body: JSON.stringify({
                name: $("businessName").value.trim(),
                owner: $("ownerName").value.trim(),
                tagline: $("tagline").value.trim()
            })
        });
        await refresh();
        alert("Business profile saved successfully!");
    } catch (error) { showError(error); }
}

async function addRevenue(event) {
    event.preventDefault();
    const date = $("revDate").value;
    const amount = Number($("revAmount").value);

    if (!date || !Number.isFinite(amount) || amount <= 0) {
        alert("Please enter a valid date and revenue amount.");
        return;
    }

    try {
        await api("/revenue", {
            method: "POST",
            body: JSON.stringify({
                date, category: $("revCategory").value, amount,
                desc: $("revDesc").value.trim()
            })
        });
        event.target.reset();
        $("revDate").value = dateToday();
        await refresh();
        alert("Revenue added successfully!");
    } catch (error) { showError(error); }
}

async function addExpense(event) {
    event.preventDefault();
    const date = $("expDate").value;
    const amount = Number($("expAmount").value);

    if (!date || !Number.isFinite(amount) || amount <= 0) {
        alert("Please enter a valid date and expense amount.");
        return;
    }

    try {
        await api("/expenses", {
            method: "POST",
            body: JSON.stringify({
                date, category: $("expCategory").value, season: $("expSeason").value,
                amount, desc: $("expDesc").value.trim()
            })
        });
        event.target.reset();
        $("expDate").value = dateToday();
        await refresh();
        alert("Expense added successfully!");
    } catch (error) { showError(error); }
}

async function addFee(event) {
    event.preventDefault();
    const amount = Number($("feeAmount").value);
    const date = $("feeDate").value;

    if (!date || !Number.isFinite(amount) || amount < 0) {
        alert("Please enter valid fee information.");
        return;
    }

    try {
        await api("/fees", {
            method: "POST",
            body: JSON.stringify({
                name: $("feeName").value, amount, date, status: $("feeStatus").value
            })
        });
        event.target.reset();
        await refresh();
        alert("Fee saved successfully!");
    } catch (error) { showError(error); }
}

async function addSupply(event) {
    event.preventDefault();
    const qty = Number($("supplyQty").value);
    const min = Number($("supplyMin").value);

    if (!Number.isInteger(qty) || qty < 0 || !Number.isInteger(min) || min < 0) {
        alert("Please enter valid stock quantities.");
        return;
    }

    try {
        await api("/supplies", {
            method: "POST",
            body: JSON.stringify({
                name: $("supplyName").value, qty, min,
                unit: $("supplyUnit").value.trim()
            })
        });
        event.target.reset();
        $("supplyMin").value = 5;
        await refresh();
        alert("Supply inventory saved successfully!");
    } catch (error) { showError(error); }
}

async function removeItem(type, id) {
    if (!confirm("Are you sure you want to delete this record?")) return;
    try {
        await api(`/${type}/${id}`, { method: "DELETE" });
        await refresh();
    } catch (error) { showError(error); }
}
window.removeItem = removeItem;

function rowButton(type, id) {
    return `<button type="button" class="danger" onclick="removeItem('${type}', ${Number(id)})">Delete</button>`;
}

function renderTable(id, rows) {
    $(id).innerHTML = rows.length ? rows.join("") : `<tr><td colspan="8">No records yet.</td></tr>`;
}

function alerts() {
    const messages = [];
    const today = new Date(dateToday() + "T00:00:00");

    data.fees.filter(fee => fee.status !== "Paid").forEach(fee => {
        const dueDate = new Date(fee.date + "T00:00:00");
        const days = Math.ceil((dueDate - today) / 86400000);
        if (days <= 7) {
            const status = days < 0 ? "overdue" : days === 0 ? "due today" : `due in ${days} day(s)`;
            messages.push(`<div class="notice">Fee reminder: <b>${safe(fee.name)}</b> (${money(fee.amount)}) is ${status} — ${safe(fee.date)}.</div>`);
        }
    });

    data.supplies.filter(item => Number(item.qty) <= Number(item.min)).forEach(item => {
        messages.push(`<div class="notice">Low stock: <b>${safe(item.name)}</b> has ${item.qty} ${safe(item.unit)} remaining. Reorder soon.</div>`);
    });

    return messages.length ? messages.join("") : `<div class="notice good">No upcoming fee or low-stock alerts.</div>`;
}

function makeChart(id, type, labels, values, label) {
    const canvas = $(id);
    if (!canvas || typeof Chart === "undefined") return;
    if (charts[id]) charts[id].destroy();

    charts[id] = new Chart(canvas, {
        type,
        data: {
            labels,
            datasets: [{
                label, data: values,
                backgroundColor: type === "doughnut"
                    ? ["#477df0", "#a78bfa", "#f4b76a", "#f6d85c", "#36a2a1", "#ef8b8b"]
                    : "#477df0",
                borderColor: "#477df0",
                borderWidth: 2,
                tension: 0.3,
                fill: false
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: type === "doughnut" } },
            scales: type === "doughnut" ? {} : { y: { beginAtZero: true } }
        }
    });
}

function updateCharts() {
    const daily = {};
    data.revenue.forEach(item => {
        daily[item.date] = (daily[item.date] || 0) + Number(item.amount);
    });
    const dailyDates = Object.keys(daily).sort();

    makeChart("revenueChart", "line", dailyDates,
        dailyDates.map(date => daily[date]), "Daily Revenue");

    const yearly = {};
    data.revenue.forEach(item => {
        const year = item.date.slice(0, 4);
        yearly[year] = (yearly[year] || 0) + Number(item.amount);
    });
    const years = Object.keys(yearly).sort();

    makeChart("yearChart", "bar", years, years.map(year => yearly[year]), "Yearly Revenue");

    const monthNames = ["January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December"];
    const selectedYear = String(new Date().getFullYear());
    const monthlyTotals = Array(12).fill(0);

    data.revenue.filter(item => item.date.startsWith(selectedYear)).forEach(item => {
        const month = Number(item.date.slice(5, 7)) - 1;
        if (month >= 0 && month < 12) monthlyTotals[month] += Number(item.amount);
    });
    makeChart("salesChart", "bar", monthNames, monthlyTotals, `Monthly Sales (${selectedYear})`);

    const seasons = ["Winter", "Spring", "Summer", "Fall"];
    makeChart("seasonChart", "bar", seasons,
        seasons.map(season => sum(data.expenses.filter(item => item.season === season))), "Expenses");

    const categories = [...new Set(data.expenses.map(item => item.category))];
    makeChart("categoryChart", "doughnut",
        categories.length ? categories : ["No expenses"],
        categories.length ? categories.map(category =>
            sum(data.expenses.filter(item => item.category === category))) : [0],
        "Expenses");
}

function render() {
    $("businessName").value = data.profile.name || "";
    $("ownerName").value = data.profile.owner || "";
    $("tagline").value = data.profile.tagline || "";

    const revenue = sum(data.revenue);
    const expenses = sum(data.expenses);
    $("totalRevenue").textContent = money(revenue);
    $("totalExpenses").textContent = money(expenses);
    $("netIncome").textContent = money(revenue - expenses);

    renderTable("revenueRows", data.revenue.map(item => `<tr>
        <td>${safe(item.date)}</td><td>${safe(item.category)}</td><td>${safe(item.desc)}</td>
        <td>${money(item.amount)}</td><td>${rowButton("revenue", item.id)}</td></tr>`));

    renderTable("expenseRows", data.expenses.map(item => `<tr>
        <td>${safe(item.date)}</td><td>${safe(item.category)}</td><td>${safe(item.season)}</td>
        <td>${safe(item.desc)}</td><td>${money(item.amount)}</td>
        <td>${rowButton("expenses", item.id)}</td></tr>`));

    renderTable("feeRows", data.fees.map(item => `<tr>
        <td>${safe(item.name)}</td><td>${safe(item.date)}</td><td>${money(item.amount)}</td>
        <td>${safe(item.status)}</td><td>${rowButton("fees", item.id)}</td></tr>`));

    renderTable("supplyRows", data.supplies.map(item => `<tr>
        <td>${safe(item.name)}</td><td>${item.qty} ${safe(item.unit)}</td><td>${item.min}</td>
        <td>${Number(item.qty) <= Number(item.min) ? '<b style="color:#b45309">Low stock</b>' : 'In stock'}</td>
        <td>${rowButton("supplies", item.id)}</td></tr>`));

    const alertHTML = alerts();
    $("dashboardAlerts").innerHTML = alertHTML;
    $("allAlerts").innerHTML = alertHTML;
    updateCharts();
}

function setupNavigation() {
    const navButtons = document.querySelectorAll(".nav");
    const pages = document.querySelectorAll(".page");

    navButtons.forEach(button => button.addEventListener("click", () => {
        navButtons.forEach(nav => nav.classList.remove("active"));
        pages.forEach(page => page.classList.remove("active"));
        button.classList.add("active");

        const page = $(button.dataset.page);
        if (page) page.classList.add("active");
        $("pageTitle").textContent = button.dataset.page === "dashboard"
            ? "BizTrack Dashboard" : button.textContent;
        Object.values(charts).forEach(chart => chart.resize());
    }));
}

async function initialize() {
    $("today").textContent = new Date().toLocaleDateString();
    $("revDate").value = dateToday();
    $("expDate").value = dateToday();

    setupNavigation();
    $("profileForm").addEventListener("submit", saveProfile);
    $("revenueForm").addEventListener("submit", addRevenue);
    $("expenseForm").addEventListener("submit", addExpense);
    $("feeForm").addEventListener("submit", addFee);
    $("supplyForm").addEventListener("submit", addSupply);

    try {
        await migrateOldBrowserData();
        await refresh();
        console.log("BizTrack connected to SQLite successfully.");
    } catch (error) {
        console.error(error);
        alert("BizTrack could not connect to the database. Make sure the Node.js server is running, then refresh this page.\n\n" + error.message);
    }
}

document.addEventListener("DOMContentLoaded", initialize);
