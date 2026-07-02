/**
 * components/DateTimeField.tsx
 *
 * Selector de fecha + hora para el comprobante. Reemplaza el TextInput de texto
 * plano ('YYYY-MM-DD') por pickers nativos, para evitar errores de tipeo.
 *
 * Contrato de valores (para calzar con la DB):
 *  - date: 'YYYY-MM-DD' o '' (vacío = sin fecha).
 *  - time: 'HH:MM' o '' (vacío = sin hora).
 * Se muestran al usuario en formato local (dd/mm/aaaa y HH:MM).
 */
import { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
  Modal,
} from 'react-native';
import DateTimePicker, {
  type DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { colors } from '../lib/theme';

const pad = (n: number) => String(n).padStart(2, '0');

/** 'YYYY-MM-DD' → Date local (hoy si el string es inválido/vacío). */
function parseDate(s: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return new Date();
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** Date → 'YYYY-MM-DD' (local). */
function fmtDateValue(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 'HH:MM' → Date local con esa hora (hoy si es inválido/vacío). */
function parseTime(s: string): Date {
  const d = new Date();
  const m = /^(\d{2}):(\d{2})$/.exec(s.trim());
  if (m) d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return d;
}

/** Date → 'HH:MM' (local). */
function fmtTimeValue(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 'YYYY-MM-DD' → 'dd/mm/aaaa' para mostrar. */
function displayDate(s: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return s.trim();
  return `${m[3]}/${m[2]}/${m[1]}`;
}

interface Props {
  /** 'YYYY-MM-DD' o ''. */
  date: string;
  /** 'HH:MM' o ''. */
  time: string;
  onChangeDate: (v: string) => void;
  onChangeTime: (v: string) => void;
}

type Mode = 'date' | 'time';

export default function DateTimeField({ date, time, onChangeDate, onChangeTime }: Props) {
  // En iOS el picker no se autocierra: lo mostramos en un modal con "Listo".
  // En Android es un diálogo nativo que se cierra solo en cada onChange.
  const [openMode, setOpenMode] = useState<Mode | null>(null);
  // Valor temporal mientras el usuario gira el spinner (solo iOS).
  const [tempDate, setTempDate] = useState<Date>(new Date());

  function open(mode: Mode) {
    setTempDate(mode === 'date' ? parseDate(date) : parseTime(time));
    setOpenMode(mode);
  }

  function commit(mode: Mode, d: Date) {
    if (mode === 'date') onChangeDate(fmtDateValue(d));
    else onChangeTime(fmtTimeValue(d));
  }

  // Android: onChange trae el valor final y cerramos de una.
  function onAndroidChange(event: DateTimePickerEvent, selected?: Date) {
    const mode = openMode;
    setOpenMode(null);
    if (event.type === 'set' && selected && mode) commit(mode, selected);
  }

  // iOS: onChange solo actualiza el valor temporal; se confirma con "Listo".
  function onIosChange(_event: DateTimePickerEvent, selected?: Date) {
    if (selected) setTempDate(selected);
  }

  return (
    <View style={styles.row}>
      <TouchableOpacity style={styles.field} onPress={() => open('date')} activeOpacity={0.7}>
        <Text style={styles.fieldLabel}>Fecha</Text>
        <Text style={[styles.fieldValue, !date && styles.placeholder]}>
          {date ? displayDate(date) : 'Elegir'}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.field} onPress={() => open('time')} activeOpacity={0.7}>
        <Text style={styles.fieldLabel}>Hora</Text>
        <Text style={[styles.fieldValue, !time && styles.placeholder]}>
          {time || 'Elegir'}
        </Text>
      </TouchableOpacity>

      {/* Android: diálogo nativo, se renderiza mientras openMode !== null. */}
      {Platform.OS === 'android' && openMode && (
        <DateTimePicker
          value={openMode === 'date' ? parseDate(date) : parseTime(time)}
          mode={openMode}
          is24Hour
          onChange={onAndroidChange}
        />
      )}

      {/* iOS: modal con spinner + botón Listo. */}
      {Platform.OS === 'ios' && (
        <Modal
          visible={openMode !== null}
          transparent
          animationType="slide"
          onRequestClose={() => setOpenMode(null)}
        >
          <View style={styles.iosBackdrop}>
            <View style={styles.iosSheet}>
              <View style={styles.iosBar}>
                <TouchableOpacity onPress={() => setOpenMode(null)}>
                  <Text style={styles.iosCancel}>Cancelar</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    if (openMode) commit(openMode, tempDate);
                    setOpenMode(null);
                  }}
                >
                  <Text style={styles.iosDone}>Listo</Text>
                </TouchableOpacity>
              </View>
              {openMode && (
                <DateTimePicker
                  value={tempDate}
                  mode={openMode}
                  is24Hour
                  display="spinner"
                  themeVariant="dark"
                  onChange={onIosChange}
                />
              )}
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  field: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: colors.bgInput,
  },
  fieldLabel: {
    fontSize: 11,
    color: colors.textMuted,
    marginBottom: 2,
  },
  fieldValue: {
    fontSize: 15,
    color: colors.text,
  },
  placeholder: {
    color: colors.textMuted,
  },
  iosBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  iosSheet: {
    backgroundColor: colors.bgElevated,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    paddingBottom: 20,
  },
  iosBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  iosCancel: {
    fontSize: 16,
    color: colors.textMuted,
  },
  iosDone: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.accent,
  },
});
