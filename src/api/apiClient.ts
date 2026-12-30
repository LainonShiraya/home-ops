export type TokenGetter = () => Promise<string | null>;

export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
  }
}

const configuredApiOrigin = import.meta.env.VITE_API_URL
  || (import.meta.env.DEV ? 'http://localhost:3000' : '/api');
const usesSameOriginApiProxy = configuredApiOrigin === '/api';
const apiOrigin = usesSameOriginApiProxy ? '' : configuredApiOrigin.replace(/\/$/, '');
const apiPathPrefix = usesSameOriginApiProxy ? '/api' : '';

export function getApiErrorMessage(error: unknown, fallback = 'Nie udało się wykonać operacji.'): string {
  if (error instanceof ApiError) {
    if (error.status === 409 && /completed task cannot be edited|completed task cannot be deleted/i.test(error.message)) {
      return 'Ukończonego zadania nie można edytować ani usunąć. Otwórz je ponownie i spróbuj jeszcze raz.';
    }
    if (error.status === 409 && /recipients no longer have enough points/i.test(error.message)) return 'Nie można ponownie otworzyć zadania: co najmniej jedna osoba wydała już przyznane punkty. Salda nie zmieniono.';
    if (error.status === 409 && /kolejne zadanie/i.test(error.message)) return 'Nie można ponownie otworzyć tego wystąpienia, ponieważ seria ma już kolejne zadanie.';
    if (error.status === 409 && /nie jest pominięte/i.test(error.message)) return 'To wystąpienie nie jest już pominięte. Odśwież listę zadań.';
    if (error.status === 409 && /seria już nie istnieje/i.test(error.message)) return 'Nie można przywrócić tego wystąpienia, ponieważ jego seria już nie istnieje.';
    if (error.status === 409) return 'Stan zadania zmienił się. Odśwież listę i spróbuj ponownie.';
    if (error.status === 401) return 'Sesja wygasła. Zaloguj się ponownie.';
    if (error.status === 403) return 'Nie masz uprawnień do wykonania tej operacji.';
    if (error.status === 404) return 'Nie znaleziono tego elementu. Odśwież widok i spróbuj ponownie.';
    if (error.status === 400 && /time does not exist in the household time zone/i.test(error.message)) return 'Ta godzina nie występuje w strefie czasowej gospodarstwa w wybranym dniu.';
    if (error.status === 400 && /task time requires a task date/i.test(error.message)) return 'Aby ustawić godzinę, najpierw wybierz datę.';
    if (error.status === 400) return 'Dane operacji są nieprawidłowe. Sprawdź formularz i spróbuj ponownie.';
    if (error.status >= 500) return 'Serwer napotkał problem. Spróbuj ponownie za chwilę.';
    return error.message || fallback;
  }
  if (error instanceof TypeError) return 'Nie udało się połączyć z serwerem. Sprawdź połączenie i spróbuj ponownie.';
  return error instanceof Error ? error.message : fallback;
}

export async function apiRequest<T>(
  getToken: TokenGetter,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const token = await getToken();
  if (!token) throw new ApiError('Twoja sesja wygasła. Zaloguj się ponownie.', 401);

  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

  const response = await fetch(`${apiOrigin}${apiPathPrefix}${path}`, { ...init, headers });
  if (response.status === 204) return undefined as T;

  const payload = await response.json().catch(() => undefined) as
    | { message?: string | string[] }
    | undefined;
  if (!response.ok) {
    const message = Array.isArray(payload?.message)
      ? payload.message.join(', ')
      : payload?.message ?? 'Nie udało się wykonać operacji.';
    throw new ApiError(message, response.status);
  }
  return payload as T;
}
