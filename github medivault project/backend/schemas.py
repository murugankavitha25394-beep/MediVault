"""Pydantic v2 request and response validation schemas."""
from typing import Any, List, Optional
from pydantic import BaseModel, EmailStr, Field, field_validator
from security import USERNAME_REGEX


ALLOWED_ORDER_STATUSES = [
    "Pending",
    "Confirmed",
    "Processing",
    "Shipped",
    "Out for Delivery",
    "Completed",
    "Cancelled",
]


class RegisterIn(BaseModel):
    username: str = Field(min_length=3, max_length=40)
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    confirm_password: Optional[str] = None
    phone: str = Field(default="", max_length=40)
    address: str = Field(default="", max_length=500)
    portal: str = Field(default="user")
    admin_registration_code: Optional[str] = None

    @field_validator("username")
    @classmethod
    def check_username(cls, v: str) -> str:
        v = v.strip().lower()
        if not USERNAME_REGEX.match(v):
            raise ValueError(
                "Username must be 3-40 characters and contain only letters, numbers, '_', '.', or '-'."
            )
        return v

    @field_validator("full_name")
    @classmethod
    def clean_name(cls, v: str) -> str:
        v = v.strip()
        if len(v) < 2:
            raise ValueError("Full name must be at least 2 characters.")
        return v


class LoginIn(BaseModel):
    identifier: str = Field(min_length=2, max_length=191)
    password: str = Field(min_length=1, max_length=128)
    remember_me: bool = False
    portal: str = Field(default="user")


class ForgotPasswordIn(BaseModel):
    email: EmailStr


class VerifyOtpIn(BaseModel):
    email: EmailStr
    otp: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")


class ResetPasswordIn(BaseModel):
    reset_token: str = Field(min_length=16, max_length=256)
    new_password: str = Field(min_length=8, max_length=128)
    confirm_password: Optional[str] = None


class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)
    confirm_password: Optional[str] = None


class GitHubExchangeIn(BaseModel):
    code: str = Field(min_length=16, max_length=256)


class ProfileUpdateIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    phone: str = Field(default="", max_length=40)
    address: str = Field(default="", max_length=500)


class MedicineIn(BaseModel):
    name: str = Field(min_length=2, max_length=180)
    category: str = Field(default="Tablet", min_length=2, max_length=80)
    stock: int = Field(ge=0, le=1_000_000)
    price: float = Field(ge=0, le=1_000_000)
    image: str = Field(default="", max_length=500)
    uses: str = Field(default="", max_length=1000)
    description: str = Field(default="", max_length=2000)
    dose_info: str = Field(default="", max_length=1000)


class MedicinePatchIn(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=180)
    category: Optional[str] = Field(default=None, min_length=2, max_length=80)
    stock: Optional[int] = Field(default=None, ge=0, le=1_000_000)
    price: Optional[float] = Field(default=None, ge=0, le=1_000_000)
    image: Optional[str] = Field(default=None, max_length=500)
    uses: Optional[str] = Field(default=None, max_length=1000)
    description: Optional[str] = Field(default=None, max_length=2000)
    dose_info: Optional[str] = Field(default=None, max_length=1000)


class CartItemIn(BaseModel):
    id: int
    name: str = ""
    category: str = "Tablet"
    price: float = Field(ge=0, default=0)
    qty: int = Field(ge=1, le=999, default=1)
    stock: int = Field(ge=0, default=0)
    image: str = ""


class CartIn(BaseModel):
    items: List[dict] = Field(default_factory=list)


class OrderItemIn(BaseModel):
    medicine_id: Optional[int] = None
    id: Optional[int] = None
    name: Optional[str] = None
    category: str = "Tablet"
    qty: int = Field(ge=1, le=999, default=1)
    price: Optional[float] = Field(default=None, ge=0)


class OrderCreateIn(BaseModel):
    items: List[OrderItemIn] = Field(min_length=1)
    customer_name: Optional[str] = Field(default=None, max_length=150)
    shipping_address: str = Field(default="", max_length=500)
    status: str = Field(default="Pending")


class OrderStatusIn(BaseModel):
    status: str
    note: str = Field(default="", max_length=300)

    @field_validator("status")
    @classmethod
    def check_status(cls, v: str) -> str:
        if v not in ALLOWED_ORDER_STATUSES:
            raise ValueError(
                f"Invalid status. Allowed values: {', '.join(ALLOWED_ORDER_STATUSES)}"
            )
        return v
