import Constants, { ExecutionEnvironment } from 'expo-constants';
import { listPending } from './receipts';

const REMINDER_ID = 'pending-reminder';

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
