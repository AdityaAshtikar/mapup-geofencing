export const ALERT_PAGE_SIZE: number;
export function pageCount(itemCount: number, pageSize?: number): number;
export function validPage(page: number, itemCount: number, pageSize?: number): number;
export function pageItems<T>(items: T[], page: number, pageSize?: number): { items: T[]; page: number; pageCount: number; start: number; end: number; total: number };
