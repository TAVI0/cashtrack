import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

function formatUpdateId(id: string | null | undefined): string {
  if (!id) return 'dev';
  return id.slice(0, 8);
}

function formatDate(date: Date | null | undefined): string {
  if (!date) return '';
  return (
    ' · ' +
    date.toISOString().slice(5, 10) // MM-DD
  );
}

export default function VersionBadge() {
  const insets = useSafeAreaInsets();

  const appVersion = Constants.expoConfig?.version ?? '?';

  const isEmbedded = Updates.isEmbeddedLaunch ?? true;
  const updateId = Updates.updateId;
  const channel = Updates.channel;
  const createdAt = Updates.createdAt;

  const updateLabel = isEmbedded ? 'embedded' : formatUpdateId(updateId);
  const channelLabel = channel ? ` [${channel}]` : '';
  const dateLabel = isEmbedded ? '' : formatDate(createdAt);

  const label = `v${appVersion} · ${updateLabel}${channelLabel}${dateLabel}`;

  return (
    <View
      pointerEvents="none"
      style={[styles.container, { top: insets.top + 4 }]}
    >
      <Text style={styles.text}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    right: 8,
    zIndex: 9999,
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderRadius: 99,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  text: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 10,
    fontFamily: 'monospace',
    letterSpacing: 0.2,
  },
});
