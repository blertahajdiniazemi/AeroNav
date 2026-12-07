from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.orm import Session

from app.models import AuditLog


def record_audit(db: Session, *, user_id: uuid.UUID | None, action: str, target_type: str, target_id: str | None = None, details: dict[str, Any] | None = None, request_id: str | None = None) -> None:
    db.add(AuditLog(user_id=user_id, action=action, target_type=target_type, target_id=target_id, details=details or {}, request_id=request_id))
