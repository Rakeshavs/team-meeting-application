import uuid
from fastapi import APIRouter
from pydantic import BaseModel
from typing import Optional
from core.database import execute_query, get_db_connection

router = APIRouter(
    prefix="/api/users",
    tags=["Users"]
)

class UserSyncRequest(BaseModel):
    id: str
    email: str
    name: str
    picture: Optional[str] = None

@router.post("/sync")
async def sync_user(user: UserSyncRequest):
    conn = get_db_connection()
    try:
        cursor = execute_query(conn, "SELECT id FROM users WHERE email = %s", (user.email,))
        existing_user = cursor.fetchone()

        if existing_user:
            execute_query(
                conn,
                """
                UPDATE users 
                SET name = %s, profile_picture = %s, updated_at = CURRENT_TIMESTAMP
                WHERE email = %s
                """,
                (user.name, user.picture, user.email)
            )
        else:
            user_id = str(uuid.uuid4())
            execute_query(
                conn,
                """
                INSERT INTO users (id, email, name, profile_picture)
                VALUES (%s, %s, %s, %s)
                """,
                (user_id, user.email, user.name, user.picture)
            )
        conn.commit()
    finally:
        conn.close()
    
    return {"status": "success", "message": "User synchronized"}
