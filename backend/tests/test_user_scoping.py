"""Every Supabase query a request makes is scoped to the signed-in user.

The routers use the SERVICE-ROLE client (database.get_supabase), which
bypasses Row Level Security, so the `.eq("user_id", user.id)` on each query is
the ONLY thing keeping one user's data away from another (CLAUDE.md, "Two
Supabase clients, two trust levels"). That rule was enforced by review alone.
This test enforces it on every query chain in routers/ and services/:

  * a read, update or delete must carry `.eq(...)` or `.in_(...)` on `user_id`
    (or `id`, for profiles) with a value that names the user;
  * an insert or upsert must put the user's id in the row it writes.

Background sweeps legitimately touch every user's rows; they are listed in
ALL_USERS_BY_DESIGN with the reason, so adding a new one is a visible
decision rather than a silent exception. The check is static (it reads the
source), so it also covers code paths no test happens to execute.
"""
import ast
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]

ALL_USERS_BY_DESIGN = {
    "services/cleanup_service.py": "daily retention job: deletes old rows for everyone by date",
    "services/notification_scheduler.py": "push sweep: batched reads across every push-enabled user",
    "services/pet_scheduler.py": "hearts sweep: batched reads across every profile",
    "services/push_service.py": "updates/deletes one subscription row by its own id after a send",
    "services/schema_version.py": "reads which migrations are applied; the table holds nobody's data",
}

READ_WRITE_FILTERS = {"eq", "in_"}
USER_COLUMNS = {"user_id", "id"}


def _query_chains(tree: ast.AST):
    """Yields (execute_call, [(method, call), ...]) for every chain that
    starts at `.table(...)` and ends in `.execute()`."""
    for node in ast.walk(tree):
        if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "execute"):
            continue
        steps = []
        cur = node.func.value
        while True:
            if isinstance(cur, ast.Call) and isinstance(cur.func, ast.Attribute):
                steps.append((cur.func.attr, cur))
                cur = cur.func.value
            elif isinstance(cur, ast.Attribute):
                cur = cur.value
            else:
                break
        steps.reverse()
        if steps and steps[0][0] == "table":
            yield node, steps


def _names_the_user(expr: ast.AST) -> bool:
    return "user" in ast.unparse(expr)


def _has_user_filter(steps) -> bool:
    for method, call in steps:
        if method in READ_WRITE_FILTERS and len(call.args) == 2:
            column = call.args[0]
            if isinstance(column, ast.Constant) and column.value in USER_COLUMNS and _names_the_user(call.args[1]):
                return True
    return False


def _enclosing_functions(tree: ast.AST, node: ast.AST):
    """Every function the query sits inside, innermost first — a payload is
    often built in the route and written from a nested helper."""
    found = [
        candidate
        for candidate in ast.walk(tree)
        if isinstance(candidate, (ast.FunctionDef, ast.AsyncFunctionDef))
        and candidate.lineno <= node.lineno <= (candidate.end_lineno or candidate.lineno)
    ]
    return sorted(found, key=lambda f: f.lineno, reverse=True)


def _write_carries_user(functions) -> bool:
    """An insert/upsert payload that sets user_id (or id) to the user. The
    payload is often a dict built earlier in the function, so the enclosing
    functions are searched for that key/value pair rather than only the
    literal passed to the call."""
    for node in (n for function in functions for n in ast.walk(function)):
        if isinstance(node, ast.Dict):
            for key, value in zip(node.keys, node.values):
                if isinstance(key, ast.Constant) and key.value in USER_COLUMNS and value is not None and _names_the_user(value):
                    return True
        # payload["user_id"] = user.id
        if isinstance(node, ast.Assign):
            for target in node.targets:
                if (
                    isinstance(target, ast.Subscript)
                    and isinstance(target.slice, ast.Constant)
                    and target.slice.value in USER_COLUMNS
                    and _names_the_user(node.value)
                ):
                    return True
    return False


def _violations():
    found = []
    for folder in ("routers", "services"):
        for path in sorted((BACKEND / folder).glob("*.py")):
            rel = f"{folder}/{path.name}"
            if rel in ALL_USERS_BY_DESIGN:
                continue
            tree = ast.parse(path.read_text())
            for execute_call, steps in _query_chains(tree):
                methods = {m for m, _ in steps}
                if _has_user_filter(steps):
                    continue
                if methods & {"insert", "upsert"} and _write_carries_user(_enclosing_functions(tree, execute_call)):
                    continue
                table = ast.unparse(steps[0][1].args[0]) if steps[0][1].args else "?"
                found.append(f"{rel}:{execute_call.lineno} table={table} ops={sorted(methods - {'table'})}")
    return found


def test_every_request_query_is_scoped_to_the_user():
    violations = _violations()
    assert not violations, (
        "Supabase queries without a per-user filter (the service-role client bypasses RLS, "
        "so this filter is the only isolation between users):\n  " + "\n  ".join(violations)
    )


def test_the_checker_actually_detects_an_unscoped_query():
    """Guards the guard: a query with no user filter must be reported."""
    sample = ast.parse(
        "async def leak(user):\n"
        "    return supabase.table('daily_logs').select('*').eq('log_date', '2026-11-15').execute()\n"
        "async def ok(user):\n"
        "    return supabase.table('daily_logs').select('*').eq('user_id', user.id).execute()\n"
    )
    flagged = [execute.lineno for execute, steps in _query_chains(sample) if not _has_user_filter(steps)]
    assert flagged == [2]


def test_the_exemptions_still_exist():
    """A deleted or renamed file must not leave a stale exemption behind."""
    for rel in ALL_USERS_BY_DESIGN:
        assert (BACKEND / rel).exists(), f"{rel} is exempt but no longer exists"
