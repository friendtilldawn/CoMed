"""Import endpoints (.apkg)."""
import os
import shutil
import tempfile
import zipfile

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from ..apkg import import_apkg
from ..common import get_current_user, normalize_category
from ..db import TMP_DIR, get_db
from ..perms import edit_system, edit_topic, require_edit

router = APIRouter(prefix="/api")


@router.post("/import/apkg")
def import_anki(
    file: UploadFile = File(...),
    mode: str = Form("course"),  # course (new private course) | topic | system | auto (into a course)
    system_id: str = Form(""),
    topic_id: str = Form(""),
    course_id: str = Form(""),
    course_title: str = Form(""),
    default_category: str = Form("other"),
    infer_tags: bool = Form(True),
    skip_root: bool = Form(False),
    include_suspended: bool = Form(False),
    user=Depends(get_current_user),
    con=Depends(get_db, scope="function"),
):
    if mode not in ("topic", "system", "auto", "course"):
        raise HTTPException(400, "invalid_mode")
    sid = int(system_id) if system_id else None
    tid = int(topic_id) if topic_id else None
    cid = int(course_id) if course_id else None
    if mode == "auto":
        if not cid:
            raise HTTPException(400, "course_required")
        require_edit(con, user, cid)
    if mode == "topic":
        row = con.execute("SELECT id FROM topics WHERE id=?", (tid,)).fetchone() if tid else None
        if not row:
            raise HTTPException(400, "topic_required")
        edit_topic(con, user, tid)
    if mode == "system":
        row = con.execute("SELECT id FROM systems WHERE id=?", (sid,)).fetchone() if sid else None
        if not row:
            raise HTTPException(400, "system_required")
        edit_system(con, user, sid)
    fd, path = tempfile.mkstemp(suffix=".apkg", dir=TMP_DIR)
    try:
        with os.fdopen(fd, "wb") as out:
            shutil.copyfileobj(file.file, out, 1024 * 1024)
        try:
            return import_apkg(con, path, mode, system_id=sid, topic_id=tid, course_id=cid, owner_id=user["id"],
                               course_title=course_title.strip(),
                               file_stem=os.path.splitext(os.path.basename(file.filename or ""))[0],
                               default_category=normalize_category(default_category), infer_tags=infer_tags,
                               skip_root=skip_root, include_suspended=include_suspended)
        except zipfile.BadZipFile:
            raise HTTPException(400, "not_an_anki_package")
        except ValueError as e:
            raise HTTPException(400, str(e) or "import_failed")
    finally:
        try:
            os.remove(path)
        except OSError:
            pass
