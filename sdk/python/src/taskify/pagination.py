"""Iterators that follow cursor pages."""

from __future__ import annotations

from collections.abc import AsyncIterator, Awaitable, Callable, Iterator
from typing import Protocol, TypeVar

from ._ops import Op

P = TypeVar("P")
T = TypeVar("T")


class SyncRunner(Protocol):
    def run(self, op: Op[P]) -> P: ...


class AsyncRunner(Protocol):
    def run(self, op: Op[P]) -> Awaitable[P]: ...


def iterate(
    client: SyncRunner,
    make_op: Callable[[str | None], Op[P]],
    items: Callable[[P], list[T]],
    next_cursor: Callable[[P], str | None] = lambda page: getattr(page, "next_cursor", None),
) -> Iterator[T]:
    """Yields every item, fetching the next page only when the last one is used up."""
    cursor: str | None = None
    while True:
        page = client.run(make_op(cursor))
        yield from items(page)
        cursor = next_cursor(page)
        if not cursor:
            return


async def aiterate(
    client: AsyncRunner,
    make_op: Callable[[str | None], Op[P]],
    items: Callable[[P], list[T]],
    next_cursor: Callable[[P], str | None] = lambda page: getattr(page, "next_cursor", None),
) -> AsyncIterator[T]:
    cursor: str | None = None
    while True:
        page = await client.run(make_op(cursor))
        for item in items(page):
            yield item
        cursor = next_cursor(page)
        if not cursor:
            return


__all__ = ["iterate", "aiterate", "SyncRunner", "AsyncRunner"]
