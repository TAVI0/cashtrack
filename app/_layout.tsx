import 'react-native-get-random-values';
import { Stack } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { initDb } from '../lib/db';
import {
  setupNotificationsHandler,
  requestNotificationsPermission,
  schedulePendingReminderIfNeeded,
  scheduleRecurringReminders,
} from '../lib/notifications';
import { colors } from '../lib/theme';
import VersionBadge from '../components/VersionBadge';

export default function RootLayout() {
  useEffect(() => {
    initDb()
      .then(() => console.log('[db] ready'))
      .catch((err) => console.error('[db] error', err));
  }, []);

  useEffect(() => {
    setupNotificationsHandler();
    requestNotificationsPermission()
      .then(async (granted) => {
        if (!granted) return;
        await schedulePendingReminderIfNeeded();
        await scheduleRecurringReminders();
      })
      .catch((err) => console.warn('[notifications] error', err));
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
        }}
      />
      <VersionBadge />
    </View>
  );
}
