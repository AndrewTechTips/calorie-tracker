"""What someone writes to us from Settings. Read in Supabase's Table Editor
(public.feedback); nothing here gives it back to the app."""
from fastapi import APIRouter, Depends, Request, Response
from fastapi.concurrency import run_in_threadpool

from auth import get_current_user, rate_limit_key
from database import get_supabase
from models import FeedbackCreate
from rate_limit import limiter

router = APIRouter(prefix="/feedback", tags=["feedback"])


@router.post("", status_code=204)
@limiter.limit("10/day;3/minute", key_func=rate_limit_key)
async def send_feedback(request: Request, response: Response, body: FeedbackCreate, user=Depends(get_current_user)) -> None:
    row = {**body.model_dump(), "user_id": user.id}
    await run_in_threadpool(lambda: get_supabase().table("feedback").insert(row).execute())
