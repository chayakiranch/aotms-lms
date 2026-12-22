import ssl
from contextlib import contextmanager
from queue import Empty, Full, LifoQueue
from time import monotonic
from urllib.parse import unquote, urlsplit

from pg8000 import dbapi


def open_connection(database_url: str, ca_file: str | None):
    try:
        address = urlsplit(database_url)
        if address.scheme not in {"postgresql", "postgres"} or not address.hostname or not address.username:
            raise ValueError("Invalid database connection URL")
        tls = ssl.create_default_context(cafile=ca_file)
        return dbapi.connect(
            user=unquote(address.username), password=unquote(address.password or ""),
            database=unquote(address.path.lstrip("/")) or "postgres", host=address.hostname,
            port=address.port or 5432, timeout=5, ssl_context=tls,
        )
    except (ValueError, OSError) as error:
        raise dbapi.InterfaceError("Database connection unavailable") from error


course_connections = LifoQueue(maxsize=8)
read_connections = LifoQueue(maxsize=8)


@contextmanager
def database_read_cursor(database_url: str, ca_file: str | None = None):
    """Read-only pooled connections avoid transaction round trips for single reads."""
    key = (database_url, ca_file)
    connection = None
    while True:
        try:
            previous_key, released_at, candidate = read_connections.get_nowait()
        except Empty:
            break
        if previous_key == key and monotonic() - released_at < 60:
            connection = candidate
            break
        close_connection(candidate)
    if connection is None:
        connection = open_connection(database_url, ca_file)
        try:
            connection.autocommit = True
            cursor = connection.cursor()
            cursor.execute("set default_transaction_read_only = on")
            cursor.execute("set statement_timeout = '5s'")
        except Exception:
            close_connection(connection)
            raise
    reusable = False
    try:
        yield connection.cursor()
        reusable = True
    finally:
        if reusable:
            try:
                read_connections.put_nowait((key, monotonic(), connection))
            except Full:
                close_connection(connection)
        else:
            close_connection(connection)


def set_admin_actor(cursor, user):
    cursor.execute("select set_config('aotms.admin_actor', %s, true)", (user.get("email") or user.get("id") or "Administrator",))


def close_connection(connection):
    try:
        connection.close()
    except dbapi.Error:
        pass


@contextmanager
def database_cursor(database_url: str, ca_file: str | None = None, *, reuse: bool = False):
    key = (database_url, ca_file)
    connection = None
    if reuse:
        while True:
            try:
                previous_key, released_at, candidate = course_connections.get_nowait()
            except Empty:
                break
            if previous_key == key and monotonic() - released_at < 60:
                connection = candidate
                break
            close_connection(candidate)
    from_pool = connection is not None
    if not from_pool:
        connection = open_connection(database_url, ca_file)
    reusable = False
    try:
        cursor = connection.cursor()
        try:
            cursor.execute("set local statement_timeout = 5000")
        except dbapi.Error:
            if not from_pool:
                raise
            close_connection(connection)
            connection = open_connection(database_url, ca_file)
            cursor = connection.cursor()
            cursor.execute("set local statement_timeout = 5000")
        yield cursor
        connection.commit()
        reusable = reuse
    except Exception:
        try:
            connection.rollback()
        except dbapi.Error:
            pass
        raise
    finally:
        if reusable:
            try:
                course_connections.put_nowait((key, monotonic(), connection))
            except Full:
                close_connection(connection)
        else:
            close_connection(connection)
