import { useEffect, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { colors } from './theme';

export interface DialogButton {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void | Promise<void>;
}

interface DialogRequest {
  id: number;
  title: string;
  message?: string;
  buttons: DialogButton[];
}

type Listener = (req: DialogRequest | null) => void;

let listener: Listener | null = null;
let counter = 0;
let queue: DialogRequest[] = [];

function showNext() {
  listener?.(queue[0] ?? null);
}

/** Reemplazo de Alert.alert con el estilo visual de la app (mismo signature). */
export function alert(title: string, message?: string, buttons?: DialogButton[]): void {
  const req: DialogRequest = {
    id: ++counter,
    title,
    message,
    buttons: buttons && buttons.length > 0 ? buttons : [{ text: 'OK' }],
  };
  queue.push(req);
  if (queue.length === 1) showNext();
}

function dismiss(req: DialogRequest) {
  queue = queue.filter((q) => q.id !== req.id);
  showNext();
}

/** Montar una sola vez en el layout raíz. Escucha alert() vía singleton. */
export function DialogHost() {
  const [current, setCurrent] = useState<DialogRequest | null>(null);

  useEffect(() => {
    listener = setCurrent;
    return () => {
      listener = null;
    };
  }, []);

  if (!current) return null;

  function handlePress(btn: DialogButton, req: DialogRequest) {
    dismiss(req);
    btn.onPress?.();
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => {}}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>{current.title}</Text>
          {current.message ? <Text style={styles.message}>{current.message}</Text> : null}
          <View style={styles.buttonRow}>
            {current.buttons.map((btn, i) => (
              <TouchableOpacity
                key={i}
                style={styles.button}
                activeOpacity={0.7}
                onPress={() => handlePress(btn, current)}
              >
                <Text
                  style={[
                    styles.buttonText,
                    btn.style === 'cancel' && styles.cancelText,
                    btn.style === 'destructive' && styles.destructiveText,
                  ]}
                >
                  {btn.text}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: colors.bgElevated,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
  },
  title: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '600',
    marginBottom: 8,
  },
  message: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 20,
  },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 20,
  },
  button: {
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  buttonText: {
    color: colors.accent,
    fontSize: 15,
    fontWeight: '600',
  },
  cancelText: {
    color: colors.textMuted,
    fontWeight: '500',
  },
  destructiveText: {
    color: colors.danger,
  },
});
