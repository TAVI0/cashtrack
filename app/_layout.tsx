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
import { DialogHost } from '../lib/dialog';
import VersionBadge from '../components/VersionBadge';
import AuthGate from '../components/AuthGate';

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
      <AuthGate>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.bg },
          }}
        />
      </AuthGate>
      <VersionBadge />
      <DialogHost />
    </View>
  );
}
