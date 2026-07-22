import 'react-native-get-random-values';
import { Stack } from 'expo-router';
import { useEffect, useRef } from 'react';
import { View, AppState, type AppStateStatus } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { initDb } from '../lib/db';
import { runSync } from '../lib/sync';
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

const SYNC_DEBOUNCE_MS = 30_000;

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

  // Re-sincroniza al volver a primer plano (debounced — no en cada foco).
  const lastSyncAttempt = useRef(0);
  useEffect(() => {
    function onChange(state: AppStateStatus) {
      if (state !== 'active') return;
      const now = Date.now();
      if (now - lastSyncAttempt.current < SYNC_DEBOUNCE_MS) return;
      lastSyncAttempt.current = now;
      runSync().catch((err) => console.warn('[sync] error en foreground', err));
    }
    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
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
