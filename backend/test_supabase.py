import os
from pathlib import Path
import psycopg2
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent / ".env")

db_url = os.getenv("DATABASE_URL") or ""
print(f"Testing connection to: {db_url.split('@')[1] if '@' in db_url else 'Invalid URL'}")

try:
    conn = psycopg2.connect(db_url)
    cursor = conn.cursor()
    cursor.execute("SELECT version();")
    record = cursor.fetchone()
    print(f"SUCCESS! Connected to: {record}")
    
    # Check if tables exist
    cursor.execute("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public';")
    tables = cursor.fetchall()
    print(f"Tables found: {[t[0] for t in tables]}")
    
    cursor.close()
    conn.close()
except Exception as e:
    print(f"FAILED to connect: {e}")
