"""Import endpoints: one upload for .apkg, JSON and .comed (detected from the content), plus course export."""
import os
import shutil
import tempfile
import zipfile

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response

from ..apkg import import_apkg
from ..common import get_current_user, normalize_category
from ..db import TMP_DIR, get_db
from ..perms import edit_system, edit_topic, require_edit, require_view
from .. import deck_json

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


def _save_upload(file: UploadFile) -> str:
    fd, path = tempfile.mkstemp(suffix=".upload", dir=TMP_DIR)
    size = 0
    with os.fdopen(fd, "wb") as out:
        while chunk := file.file.read(1024 * 1024):
            size += len(chunk)
            if size > 1024 * 1024 * 1024:
                out.close()
                os.remove(path)
                raise HTTPException(400, "deck_too_large")
            out.write(chunk)
    return path


@router.post("/import")
def import_any(
    file: UploadFile = File(...),
    mode: str = Form("course"),  # JSON/.comed: course | into.   .apkg: course | auto | system | topic
    course_id: str = Form(""),
    system_id: str = Form(""),
    topic_id: str = Form(""),
    course_title: str = Form(""),
    default_category: str = Form("other"),
    infer_tags: bool = Form(True),
    skip_root: bool = Form(False),
    dry_run: bool = Form(False),
    user=Depends(get_current_user),
    con=Depends(get_db, scope="function"),
):
    """One upload for everything. dry_run=1 returns what would happen (the preview) without saving."""
    path = _save_upload(file)
    try:
        kind = deck_json.detect(path)
        if kind == "unknown":
            raise HTTPException(400, "unknown_file_type")
        if kind in ("json", "comed"):
            try:
                deck, media = deck_json.read_bundle(path, kind)
                res = deck_json.import_deck(con, user, deck, media, mode=mode if mode in ("into", "quiz") else "course",
                                            course_id=int(course_id) if course_id else None, dry_run=dry_run)
            except deck_json.DeckError as e:
                raise HTTPException(400, {"code": e.args[0], "detail": e.detail})
            return {"type": kind, **res}
        # .apkg: the existing importer; a preview runs it and rolls back
        if mode not in ("topic", "system", "auto", "course"):
            mode = "course"
        sid = int(system_id) if system_id else None
        tid = int(topic_id) if topic_id else None
        cid = int(course_id) if course_id else None
        if mode == "auto":
            if not cid:
                raise HTTPException(400, "course_required")
            require_edit(con, user, cid)
        if mode == "topic":
            if not tid:
                raise HTTPException(400, "topic_required")
            edit_topic(con, user, tid)
        if mode == "system":
            if not sid:
                raise HTTPException(400, "system_required")
            edit_system(con, user, sid)
        con.execute("SAVEPOINT apkg_import")
        try:
            res = import_apkg(con, path, mode, system_id=sid, topic_id=tid, course_id=cid, owner_id=user["id"],
                              course_title=course_title.strip(),
                              file_stem=os.path.splitext(os.path.basename(file.filename or ""))[0],
                              default_category=normalize_category(default_category), infer_tags=infer_tags,
                              skip_root=skip_root, include_suspended=False)
        except zipfile.BadZipFile:
            con.execute("ROLLBACK TO apkg_import")
            raise HTTPException(400, "not_an_anki_package")
        except ValueError as e:
            con.execute("ROLLBACK TO apkg_import")
            raise HTTPException(400, str(e) or "import_failed")
        if dry_run:
            con.execute("ROLLBACK TO apkg_import")
            res = {**res, "course_id": None if mode == "course" else res.get("course_id")}
        con.execute("RELEASE apkg_import")
        return {"type": "apkg", "dry_run": dry_run, **res}
    finally:
        try:
            os.remove(path)
        except OSError:
            pass


@router.get("/courses/{course_id}/export")
def export_course(course_id: int, fmt: str = "json", user=Depends(get_current_user), con=Depends(get_db, scope="function")):
    """JSON (text and structure) or .comed (zip with the images and audio too). Admins and the course's owner."""
    course = require_view(con, user, course_id)
    from ..perms import can_copy
    if not can_copy(con, user, course):
        raise HTTPException(403, "forbidden")
    deck, media = deck_json.export_course(con, course_id)
    import json
    import re
    stem = re.sub(r"[^A-Za-z0-9 _-]+", "", course["title"]).strip().replace(" ", "_") or "course"
    if fmt == "comed":
        data = deck_json.bundle_zip(deck, media)
        return Response(data, media_type="application/zip",
                        headers={"Content-Disposition": f'attachment; filename="{stem}.comed"'})
    data = json.dumps(deck, ensure_ascii=False, indent=2).encode()
    return Response(data, media_type="application/json",
                    headers={"Content-Disposition": f'attachment; filename="{stem}.json"'})
