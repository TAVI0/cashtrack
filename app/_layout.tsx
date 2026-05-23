import 'react-native-get-random-values';
import { Slot } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { initDb } from '../lib/db';
import {
  setupNotificationsHandler,
  requestNotificationsPermission,
  schedulePendingReminderIfNeeded,
} from '../lib/notifications';
import { colors } from '../lib/theme';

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

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style="light" />
      <Slot />
    </View>
  );
}
