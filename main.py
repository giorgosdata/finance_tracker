from datetime import datetime
from typing import Optional, List, Dict

from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlmodel import SQLModel, Field, Session, create_engine, select

# -----------------------
# FastAPI app
# -----------------------
app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# -----------------------
# Database (SQLite)
# -----------------------
DATABASE_URL = "sqlite:///./finance.db"
engine = create_engine(DATABASE_URL, echo=False)


class Transaction(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    date: str  # "YYYY-MM-DD"
    type: str  # "income" or "expense"
    category: str
    description: str = ""
    amount: float  # always positive, type δείχνει κατεύθυνση


def create_db_and_tables():
    SQLModel.metadata.create_all(engine)


def get_session():
    with Session(engine) as session:
        yield session


@app.on_event("startup")
def on_startup():
    create_db_and_tables()


# -----------------------
# Schemas
# -----------------------
class TransactionCreate(BaseModel):
    date: str
    type: str
    category: str
    description: str = ""
    amount: float


class SummaryCategory(BaseModel):
    category: str
    income: float
    expense: float


class SummaryResponse(BaseModel):
    month: Optional[str]
    total_income: float
    total_expense: float
    balance: float
    by_category: List[SummaryCategory]


# -----------------------
# Routes
# -----------------------
@app.get("/")
def root():
    return {"message": "Finance Tracker API is running!"}


@app.get("/transactions")
def list_transactions(
    month: Optional[str] = None,  # "YYYY-MM"
    session: Session = Depends(get_session),
):
    stmt = select(Transaction)
    if month:
        # filter by month (simple string prefix on date)
        stmt = stmt.where(Transaction.date.startswith(month))
    stmt = stmt.order_by(Transaction.date.desc(), Transaction.id.desc())
    txs = session.exec(stmt).all()
    return txs


@app.post("/transactions")
def create_transaction(
    data: TransactionCreate,
    session: Session = Depends(get_session),
):
    # basic validation
    if data.type not in {"income", "expense"}:
        raise HTTPException(status_code=400, detail="type must be 'income' or 'expense'")
    if data.amount <= 0:
        raise HTTPException(status_code=400, detail="amount must be positive")

    # simple check date format (not strict, but avoids nonsense)
    try:
        datetime.strptime(data.date, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(status_code=400, detail="date must be YYYY-MM-DD")

    tx = Transaction(
        date=data.date,
        type=data.type,
        category=data.category or "Uncategorized",
        description=data.description or "",
        amount=float(data.amount),
    )
    session.add(tx)
    session.commit()
    session.refresh(tx)
    return tx


@app.delete("/transactions/{tx_id}")
def delete_transaction(tx_id: int, session: Session = Depends(get_session)):
    tx = session.get(Transaction, tx_id)
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")
    session.delete(tx)
    session.commit()
    return {"message": "Deleted", "id": tx_id}


@app.get("/summary", response_model=SummaryResponse)
def get_summary(
    month: Optional[str] = None,
    session: Session = Depends(get_session),
):
    stmt = select(Transaction)
    if month:
        stmt = stmt.where(Transaction.date.startswith(month))
    txs = session.exec(stmt).all()

    total_income = 0.0
    total_expense = 0.0

    cat_map: Dict[str, Dict[str, float]] = {}

    for tx in txs:
        if tx.type == "income":
            total_income += tx.amount
            cat = cat_map.setdefault(tx.category, {"income": 0.0, "expense": 0.0})
            cat["income"] += tx.amount
        else:
            total_expense += tx.amount
            cat = cat_map.setdefault(tx.category, {"income": 0.0, "expense": 0.0})
            cat["expense"] += tx.amount

    balance = total_income - total_expense

    by_category = [
        SummaryCategory(category=k, income=v["income"], expense=v["expense"])
        for k, v in cat_map.items()
    ]

    return SummaryResponse(
        month=month,
        total_income=round(total_income, 2),
        total_expense=round(total_expense, 2),
        balance=round(balance, 2),
        by_category=by_category,
    )
