import Constants, { ExecutionEnvironment } from 'expo-constants';
import { listPending } from './receipts';
import { listEnabledRecurring, nextReminderDate } from './recurringRepo';
import { formatMoney } from './format';

const REMINDER_ID = 'pending-reminder';
const RECURRING_PREFIX = 'recurring-';

// expo-notifications crashes on import inside Expo Go (SDK 53+ removed
// remote-notifications support). We detect the runtime and skip the import
// entirely when running in Expo Go.
const IS_EXPO_GO =
  Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

let _Notifications: typeof import('expo-notifications') | null = null;

function getNotifications(): typeof import('expo-notifications') | null {
  if (IS_EXPO_GO) return null;
  if (_Notifications) return _Notifications;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    _Notifications = require('expo-notifications');
    return _Notifications;
  } catch (err) {
    console.warn('[notifications] no se pudo cargar expo-notifications', err);
    return null;
  }
}

if (IS_EXPO_GO) {
  console.warn(
    '[notifications] Corriendo en Expo Go: notificaciones locales desactivadas. Para activarlas, usá un development build.',
  );
}

export function setupNotificationsHandler(): void {
  const N = getNotifications();
  if (!N) return;
  N.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

export async function requestNotificationsPermission(): Promise<boolean> {
  const N = getNotifications();
  if (!N) return false;
  try {
    const { status } = await N.requestPermissionsAsync();
    return status === 'granted';
  } catch (err) {
    console.warn('[notifications] requestPermissions falló', err);
    return false;
  }
}

export async function cancelPendingReminder(): Promise<void> {
  const N = getNotifications();
  if (!N) return;
  try {
    await N.cancelScheduledNotificationAsync(REMINDER_ID);
  } catch {
    // identifier not found is fine
  }
}

export async function schedulePendingReminderIfNeeded(): Promise<void> {
  const N = getNotifications();
  if (!N) return;

  await cancelPendingReminder();

  const pending = await listPending();
  if (pending.length === 0) return;

  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(10, 0, 0, 0);

  try {
    await N.scheduleNotificationAsync({
      identifier: REMINDER_ID,
      content: {
        title: 'Tenés comprobantes pendientes',
        body: `${pending.length} comprobante${pending.length === 1 ? '' : 's'} esperan tu revisión.`,
        sound: true,
      },
      trigger: {
        type: N.SchedulableTriggerInputTypes.DATE,
        date: tomorrow,
      },
    });
  } catch (err) {
    console.warn('[notifications] schedule falló', err);
  }
}

/**
 * Re-arms the local notifications for all enabled recurring reminders.
 *
 * expo-notifications has no native monthly trigger, so we schedule a single
 * one-time DATE notification for each reminder's NEXT occurrence and re-arm on
 * every app launch (and after the user edits reminders). Reliable as long as
 * the user opens the app periodically. NEVER creates receipts.
 */
export async function scheduleRecurringReminders(): Promise<void> {
  const N = getNotifications();
  if (!N) return;

  try {
    // Clear any previously-scheduled recurring reminders (handles edits/deletes).
    const scheduled = await N.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled
        .filter((s) => typeof s.identifier === 'string' && s.identifier.startsWith(RECURRING_PREFIX))
        .map((s) => N.cancelScheduledNotificationAsync(s.identifier)),
    );

    const reminders = await listEnabledRecurring();
    for (const r of reminders) {
      const date = nextReminderDate(r.day_of_month);
      const amountText = r.amount != null ? ` (~${formatMoney(r.amount)})` : '';
      await N.scheduleNotificationAsync({
        identifier: `${RECURRING_PREFIX}${r.id}`,
        content: {
          title: 'Recordatorio de gasto',
          body: `Recordá cargar: ${r.label}${amountText}`,
          sound: true,
        },
        trigger: {
          type: N.SchedulableTriggerInputTypes.DATE,
          date,
        },
      });
    }
  } catch (err) {
    console.warn('[notifications] scheduleRecurringReminders falló', err);
  }
}
