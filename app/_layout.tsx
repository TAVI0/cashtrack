import 'react-native-get-random-values';
import { Slot } from 'expo-router';
import { useEffect } from 'react';
import { initDb } from '../lib/db';
import {
  setupNotificationsHandler,
  requestNotificationsPermission,
  schedulePendingReminderIfNeeded,
} from '../lib/notifications';

export default function RootLayout() {
  useEffect(() => {
    initDb()
      .then(() => console.log('[db] ready'))
      .catch((err) => console.error('[db] error', err));
  }, []);

  useEffect(() => {
    setupNotificationsHandler();
    requestNotificationsPermission()
      .then((granted) => {
        if (granted) return schedulePendingReminderIfNeeded();
      })
      .catch((err) => console.warn('[notifications] error', err));
  }, []);

  return <Slot />;
}
