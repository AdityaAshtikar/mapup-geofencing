export const ALERT_PAGE_SIZE = 5;

export function pageCount(itemCount, pageSize = ALERT_PAGE_SIZE) {
  return Math.max(1, Math.ceil(itemCount / pageSize));
}

export function validPage(page, itemCount, pageSize = ALERT_PAGE_SIZE) {
  return Math.min(Math.max(1, page), pageCount(itemCount, pageSize));
}

export function pageItems(items, page, pageSize = ALERT_PAGE_SIZE) {
  const currentPage = validPage(page, items.length, pageSize);
  const start = (currentPage - 1) * pageSize;
  return { items: items.slice(start, start + pageSize), page: currentPage, pageCount: pageCount(items.length, pageSize), start: items.length ? start + 1 : 0, end: Math.min(start + pageSize, items.length), total: items.length };
}
