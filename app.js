const API_URL = "http://127.0.0.1:8002";

let currentYear;
let currentMonth; // 0-11
let currentFilterType = "all"; // all | income | expense

let cachedTransactions = [];
let cachedSummary = null;

const monthLabel = document.getElementById("monthLabel");
const sumIncome = document.getElementById("sumIncome");
const sumExpense = document.getElementById("sumExpense");
const sumBalance = document.getElementById("sumBalance");

const dateInput = document.getElementById("dateInput");
const typeInput = document.getElementById("typeInput");
const categoryInput = document.getElementById("categoryInput");
const amountInput = document.getElementById("amountInput");
const descInput = document.getElementById("descInput");
const formError = document.getElementById("formError");

const categoryList = document.getElementById("categoryList");
const txTable = document.getElementById("txTable");
const filterTypeSelect = document.getElementById("filterType");

// Goal elements
const goalAmountInput = document.getElementById("goalAmountInput");
const saveGoalBtn = document.getElementById("saveGoalBtn");
const goalStatus = document.getElementById("goalStatus");
const goalBarFill = document.getElementById("goalBarFill");

const GOAL_STORAGE_KEY = "finance_monthly_goal";

// ----------------------
// INIT
// ----------------------
function initMonth() {
  const now = new Date();
  currentYear = now.getFullYear();
  currentMonth = now.getMonth();
  dateInput.value = formatDateInput(now);
}

function formatDateInput(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function monthKey() {
  const m = String(currentMonth + 1).padStart(2, "0");
  return `${currentYear}-${m}`;
}

function monthLabelText() {
  const names = [
    "January","February","March","April","May","June",
    "July","August","September","October","November","December"
  ];
  return `${names[currentMonth]} ${currentYear}`;
}

// ----------------------
// GOAL logic
// ----------------------
function loadGoalFromStorage() {
  const stored = localStorage.getItem(GOAL_STORAGE_KEY);
  if (stored) {
    const goal = parseFloat(stored);
    if (!isNaN(goal) && goal >= 0) {
      goalAmountInput.value = goal.toString();
    }
  }
}

function saveGoalToStorage() {
  const val = goalAmountInput.value.trim();
  const num = parseFloat(val);
  if (isNaN(num) || num < 0) {
    goalStatus.textContent = "Goal must be a positive number or 0.";
    return;
  }
  localStorage.setItem(GOAL_STORAGE_KEY, num.toString());
  updateGoalStatus();
}

function getCurrentGoal() {
  const val = goalAmountInput.value.trim();
  const num = parseFloat(val);
  if (isNaN(num) || num <= 0) return 0;
  return num;
}

function updateGoalStatus() {
  if (!cachedSummary) return;

  const goal = getCurrentGoal();
  const balance = cachedSummary.balance || 0;

  if (!goal) {
    goalStatus.textContent = "No goal set. Set a monthly savings goal to track your progress.";
    goalBarFill.style.width = "0%";
    return;
  }

  const progress = Math.max(0, Math.min(1, balance / goal));
  const percent = Math.round(progress * 100);
  goalBarFill.style.width = `${percent}%`;

  if (balance >= goal) {
    const extra = (balance - goal).toFixed(2);
    goalStatus.textContent = `Goal reached ✅ Balance €${balance.toFixed(2)} (extra €${extra}).`;
  } else {
    const remaining = (goal - balance).toFixed(2);
    goalStatus.textContent = `Goal: €${goal.toFixed(2)} · Balance: €${balance.toFixed(2)} · You need €${remaining} more.`;
  }
}

// ----------------------
// LOAD DATA
// ----------------------
async function loadData() {
  const m = monthKey();
  monthLabel.textContent = monthLabelText();

  const sumRes = await fetch(`${API_URL}/summary?month=${m}`);
  cachedSummary = await sumRes.json();

  const txRes = await fetch(`${API_URL}/transactions?month=${m}`);
  cachedTransactions = await txRes.json();

  renderSummary();
  renderCategories();
  renderTransactions();
}

function renderSummary() {
  if (!cachedSummary) return;
  sumIncome.textContent = `€${cachedSummary.total_income.toFixed(2)}`;
  sumExpense.textContent = `€${cachedSummary.total_expense.toFixed(2)}`;
  sumBalance.textContent = `€${cachedSummary.balance.toFixed(2)}`;
  updateGoalStatus();
}

function renderCategories() {
  if (!cachedSummary || !cachedSummary.by_category.length) {
    categoryList.innerHTML = "<p class='small'>No data for this month yet.</p>";
    return;
  }

  categoryList.innerHTML = cachedSummary.by_category
    .map(cat => {
      const inc = cat.income.toFixed(2);
      const exp = cat.expense.toFixed(2);
      return `
        <div class="category-chip">
          <div class="cat-name">${cat.category}</div>
          <div class="cat-values">
            +€${inc} / -€${exp}
          </div>
        </div>
      `;
    })
    .join("");
}

function renderTransactions() {
  if (!cachedTransactions.length) {
    txTable.innerHTML = "<p class='small' style='padding:8px;'>No transactions for this month.</p>";
    return;
  }

  let list = cachedTransactions;
  if (currentFilterType !== "all") {
    list = list.filter(tx => tx.type === currentFilterType);
  }

  if (!list.length) {
    txTable.innerHTML = "<p class='small' style='padding:8px;'>No transactions for this filter.</p>";
    return;
  }

  const header = `
    <div class="tx-table-header">
      <div>Date</div>
      <div>Type</div>
      <div>Category</div>
      <div>Description</div>
      <div>Amount</div>
      <div></div>
    </div>
  `;

  const rows = list
    .map(tx => {
      const amountText = `€${tx.amount.toFixed(2)}`;
      return `
        <div class="tx-table-row">
          <div>${tx.date}</div>
          <div>
            <span class="tx-type-pill ${tx.type}">
              ${tx.type === "income" ? "Income" : "Expense"}
            </span>
          </div>
          <div>${tx.category}</div>
          <div>${tx.description || ""}</div>
          <div class="tx-amount ${tx.type}">${amountText}</div>
          <div>
            <button class="delete-btn" onclick="deleteTx(${tx.id})">X</button>
          </div>
        </div>
      `;
    })
    .join("");

  txTable.innerHTML = header + rows;
}

// ----------------------
// ADD / DELETE
// ----------------------
async function addTransaction() {
  formError.textContent = "";

  const date = dateInput.value.trim();
  const type = typeInput.value;
  const category = categoryInput.value.trim() || "Uncategorized";
  const desc = descInput.value.trim();
  const amountStr = amountInput.value.trim();

  if (!date || !amountStr) {
    formError.textContent = "Date and amount are required.";
    return;
  }

  const amount = parseFloat(amountStr);
  if (isNaN(amount) || amount <= 0) {
    formError.textContent = "Amount must be a positive number.";
    return;
  }

  const body = { date, type, category, description: desc, amount };

  try {
    const res = await fetch(`${API_URL}/transactions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    const data = await res.json();
    if (data.detail) {
      formError.textContent = data.detail;
      return;
    }

    amountInput.value = "";
    descInput.value = "";
    await loadData();
  } catch (err) {
    console.error(err);
    formError.textContent = "Error while adding transaction.";
  }
}

async function deleteTx(id) {
  if (!confirm("Delete this transaction?")) return;

  try {
    const res = await fetch(`${API_URL}/transactions/${id}`, {
      method: "DELETE",
    });
    const data = await res.json();
    if (data.detail) {
      alert(data.detail);
      return;
    }
    await loadData();
  } catch (err) {
    console.error(err);
    alert("Error deleting transaction.");
  }
}

window.deleteTx = deleteTx;

// ----------------------
// Event listeners
// ----------------------
document.getElementById("addBtn").addEventListener("click", addTransaction);

document.getElementById("prevMonthBtn").addEventListener("click", () => {
  if (currentMonth === 0) {
    currentMonth = 11;
    currentYear -= 1;
  } else {
    currentMonth -= 1;
  }
  loadData();
});

document.getElementById("nextMonthBtn").addEventListener("click", () => {
  if (currentMonth === 11) {
    currentMonth = 0;
    currentYear += 1;
  } else {
    currentMonth += 1;
  }
  loadData();
});

document.getElementById("currentMonthBtn").addEventListener("click", () => {
  initMonth();
  loadData();
});

filterTypeSelect.addEventListener("change", () => {
  currentFilterType = filterTypeSelect.value;
  renderTransactions();
});

// goal events
saveGoalBtn.addEventListener("click", saveGoalToStorage);
goalAmountInput.addEventListener("change", updateGoalStatus);

// ----------------------
// Start
// ----------------------
initMonth();
loadGoalFromStorage();
loadData();
