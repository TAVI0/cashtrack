import { useCallback, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Modal,
  StyleSheet,
  Switch,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../../lib/theme';
import { alert } from '../../lib/dialog';
import { useHideAmounts } from '../../lib/hideAmounts';
import { importDatabase } from '../../lib/importDb';
import { shareDatabaseBackup } from '../../lib/export';
import { Ionicons } from '@expo/vector-icons';
import CollapsibleSection from '../../components/CollapsibleSection';
import { formatMoney } from '../../lib/format';
import {
  listTags,
  createTag,
  updateTag,
  deleteTag,
  type Tag,
} from '../../lib/tagsRepo';
import { listBudgets, upsertBudget, deleteBudget, type Budget } from '../../lib/budgetsRepo';
import {
  listRecurring,
  createRecurring,
  updateRecurring,
  deleteRecurring,
  type RecurringReminder,
} from '../../lib/recurringRepo';
import { scheduleRecurringReminders } from '../../lib/notifications';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { runSync, getLastSyncedAt } from '../../lib/sync';
import {
  getSendWidth,
  setSendWidth,
  SEND_WIDTH_OPTIONS,
  DEFAULT_SEND_WIDTH,
  type SendWidth,
} from '../../lib/captureSettings';
import {
  listLookups,
  createLookup,
  updateLookup,
  deleteLookup,
  type LookupValue,
} from '../../lib/lookups';
import {
  listAliases,
  createAlias,
  renameAlias,
  deleteAlias,
  addNameToAlias,
  removeNameFromAlias,
  setAliasTags,
  type AliasWithNames,
} from '../../lib/aliasesRepo';
import TagPicker from '../../components/TagPicker';

// ---------------------------------------------------------------------------
// Generic edit modal
// ---------------------------------------------------------------------------

interface EditModalProps {
  visible: boolean;
  title: string;
  initialValue: string;
  onSave: (val: string) => void;
  onCancel: () => void;
}

function EditModal({ visible, title, initialValue, onSave, onCancel }: EditModalProps) {
  const [value, setValue] = useState(initialValue);
  // Keep in sync with initialValue prop when opened
  const handleOpen = useCallback(() => setValue(initialValue), [initialValue]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onShow={handleOpen}
      onRequestClose={onCancel}
    >
      <KeyboardAvoidingView
        style={styles.modalBackdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <TouchableOpacity style={styles.modalBackdropTouchable} activeOpacity={1} onPress={onCancel}>
          <TouchableOpacity activeOpacity={1} style={styles.modalBox}>
            <Text style={styles.modalTitle}>{title}</Text>
            <TextInput
              style={styles.modalInput}
              value={value}
              onChangeText={setValue}
              autoFocus
              placeholder="Nombre…"
              placeholderTextColor={colors.textMuted}
            />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalBtnCancel} onPress={onCancel}>
                <Text style={styles.modalBtnCancelText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtnSave, !value.trim() && styles.btnDisabled]}
                onPress={() => {
                  if (value.trim()) onSave(value.trim());
                }}
                disabled={!value.trim()}
              >
                <Text style={styles.modalBtnSaveText}>Guardar</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Tag section (replaces CategorySection)
// ---------------------------------------------------------------------------

function TagSection() {
  const [items, setItems] = useState<Tag[]>([]);
  const [modal, setModal] = useState<{ mode: 'add' | 'edit'; item?: Tag } | null>(null);

  const load = useCallback(async () => {
    setItems(await listTags());
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function handleSave(name: string) {
    try {
      if (modal?.mode === 'add') {
        await createTag({ name });
      } else if (modal?.item) {
        await updateTag(modal.item.id, { name });
      }
      setModal(null);
      load();
    } catch (err) {
      alert('Error', (err as Error).message);
    }
  }

  function confirmDelete(item: Tag) {
    alert(
      'Eliminar etiqueta',
      `¿Eliminás "${item.name}"?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            await deleteTag(item.id);
            load();
          },
        },
      ],
    );
  }

  return (
    <CollapsibleSection title="Etiquetas">
      {items.map((item) => (
        <View key={item.id} style={styles.row}>
          <TouchableOpacity style={styles.rowLabel} onPress={() => setModal({ mode: 'edit', item })}>
            <Text style={styles.rowText}>{item.name}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => confirmDelete(item)} style={styles.trashBtn}>
            <Ionicons name="trash-outline" size={18} color="#ef4444" />
          </TouchableOpacity>
        </View>
      ))}
      <TouchableOpacity style={styles.addBtn} onPress={() => setModal({ mode: 'add' })}>
        <Ionicons name="add" size={18} color="#2563eb" />
        <Text style={styles.addBtnText}>Agregar</Text>
      </TouchableOpacity>

      {modal && (
        <EditModal
          visible
          title={modal.mode === 'add' ? 'Nueva etiqueta' : 'Editar etiqueta'}
          initialValue={modal.item?.name ?? ''}
          onSave={handleSave}
          onCancel={() => setModal(null)}
        />
      )}
    </CollapsibleSection>
  );
}

// ---------------------------------------------------------------------------
// Lookup section (payment_method, payment_type, document_type)
// ---------------------------------------------------------------------------

interface LookupSectionProps {
  kind: string;
  title: string;
}

function LookupSection({ kind, title }: LookupSectionProps) {
  const [items, setItems] = useState<LookupValue[]>([]);
  const [modal, setModal] = useState<{ mode: 'add' | 'edit'; item?: LookupValue } | null>(null);

  const load = useCallback(async () => {
    setItems(await listLookups(kind));
  }, [kind]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function handleSave(label: string) {
    if (modal?.mode === 'add') {
      const value = label.toLowerCase().replace(/\s+/g, '_');
      await createLookup(kind, value, label);
    } else if (modal?.item) {
      await updateLookup(modal.item.id, { label });
    }
    setModal(null);
    load();
  }

  function confirmDelete(item: LookupValue) {
    alert(
      `Eliminar`,
      `¿Eliminás "${item.label}"?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            await deleteLookup(item.id);
            load();
          },
        },
      ],
    );
  }

  return (
    <CollapsibleSection title={title}>
      {items.map((item) => (
        <View key={item.id} style={styles.row}>
          <TouchableOpacity style={styles.rowLabel} onPress={() => setModal({ mode: 'edit', item })}>
            <Text style={styles.rowText}>{item.label}</Text>
            <Text style={styles.rowSubtext}>{item.value}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => confirmDelete(item)} style={styles.trashBtn}>
            <Ionicons name="trash-outline" size={18} color="#ef4444" />
          </TouchableOpacity>
        </View>
      ))}
      <TouchableOpacity style={styles.addBtn} onPress={() => setModal({ mode: 'add' })}>
        <Ionicons name="add" size={18} color="#2563eb" />
        <Text style={styles.addBtnText}>Agregar</Text>
      </TouchableOpacity>

      {modal && (
        <EditModal
          visible
          title={modal.mode === 'add' ? `Nuevo — ${title}` : `Editar — ${title}`}
          initialValue={modal.item?.label ?? ''}
          onSave={handleSave}
          onCancel={() => setModal(null)}
        />
      )}
    </CollapsibleSection>
  );
}

// ---------------------------------------------------------------------------
// Alias section
// ---------------------------------------------------------------------------

function AliasSection() {
  const [items, setItems] = useState<AliasWithNames[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [aliasModal, setAliasModal] = useState<{ mode: 'add' | 'edit'; item?: AliasWithNames } | null>(null);
  const [nameModal, setNameModal] = useState<{ aliasId: string } | null>(null);

  const load = useCallback(async () => {
    setItems(await listAliases());
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function handleSaveAlias(name: string) {
    try {
      if (aliasModal?.mode === 'add') {
        await createAlias(name);
      } else if (aliasModal?.item) {
        await renameAlias(aliasModal.item.id, name);
      }
      setAliasModal(null);
      load();
    } catch (err) {
      alert('Error', (err as Error).message);
    }
  }

  async function handleAddName(name: string) {
    if (!nameModal) return;
    await addNameToAlias(nameModal.aliasId, name);
    setNameModal(null);
    load();
  }

  async function handleChangeAliasTags(item: AliasWithNames, nextTags: string[]) {
    // Update optimista: evita que el TagPicker "salte" mientras se recarga.
    setItems((prev) => prev.map((a) => (a.id === item.id ? { ...a, tags: nextTags } : a)));
    await setAliasTags(item.id, nextTags);
  }

  function confirmDeleteAlias(item: AliasWithNames) {
    alert(
      'Eliminar alias',
      `¿Eliminás "${item.alias}" y todos sus nombres asociados?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            await deleteAlias(item.id);
            load();
          },
        },
      ],
    );
  }

  function toggleExpand(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <CollapsibleSection title="Alias">
      <Text style={styles.helpText}>
        Asociá un nombre corto a varios emisores o destinatarios. Cuando un comprobante coincida,
        se muestra el alias arriba y el nombre original al lado. Las tags que le asignes a un alias
        se aplican solas la próxima vez que aparezca (las podés sacar si en ese caso no corresponden).
      </Text>
      {items.map((item) => {
        const isOpen = expanded.has(item.id);
        return (
          <View key={item.id} style={styles.aliasBlock}>
            <View style={styles.row}>
              <TouchableOpacity style={styles.rowLabel} onPress={() => toggleExpand(item.id)}>
                <Text style={styles.rowText}>
                  {isOpen ? '▼ ' : '▶ '}{item.alias}
                </Text>
                <Text style={styles.rowSubtext}>
                  {item.names.length} nombre{item.names.length === 1 ? '' : 's'}
                  {item.tags.length > 0
                    ? ` · ${item.tags.length} tag${item.tags.length === 1 ? '' : 's'}`
                    : ''}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setAliasModal({ mode: 'edit', item })} style={styles.trashBtn}>
                <Ionicons name="pencil-outline" size={18} color={colors.textMuted} />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => confirmDeleteAlias(item)} style={styles.trashBtn}>
                <Ionicons name="trash-outline" size={18} color="#ef4444" />
              </TouchableOpacity>
            </View>
            {isOpen && (
              <View style={styles.aliasNames}>
                {item.names.length === 0 ? (
                  <Text style={styles.rowSubtext}>Todavía no hay nombres asociados.</Text>
                ) : (
                  item.names.map((n) => (
                    <View key={n.name_normalized} style={styles.nameRow}>
                      <Text style={styles.nameText} numberOfLines={1}>{n.original_name}</Text>
                      <TouchableOpacity
                        onPress={() => removeNameFromAlias(item.id, n.name_normalized).then(load)}
                        style={styles.trashBtn}
                      >
                        <Ionicons name="close" size={16} color="#ef4444" />
                      </TouchableOpacity>
                    </View>
                  ))
                )}
                <TouchableOpacity
                  style={styles.addBtn}
                  onPress={() => setNameModal({ aliasId: item.id })}
                >
                  <Ionicons name="add" size={16} color={colors.accent} />
                  <Text style={styles.addBtnText}>Agregar nombre</Text>
                </TouchableOpacity>

                <Text style={styles.aliasTagsLabel}>Tags que se aplican solas</Text>
                <TagPicker
                  selected={item.tags}
                  onChange={(next) => handleChangeAliasTags(item, next)}
                />
              </View>
            )}
          </View>
        );
      })}
      <TouchableOpacity style={styles.addBtn} onPress={() => setAliasModal({ mode: 'add' })}>
        <Ionicons name="add" size={18} color={colors.accent} />
        <Text style={styles.addBtnText}>Nuevo alias</Text>
      </TouchableOpacity>

      {aliasModal && (
        <EditModal
          visible
          title={aliasModal.mode === 'add' ? 'Nuevo alias' : 'Renombrar alias'}
          initialValue={aliasModal.item?.alias ?? ''}
          onSave={handleSaveAlias}
          onCancel={() => setAliasModal(null)}
        />
      )}
      {nameModal && (
        <EditModal
          visible
          title="Agregar nombre asociado"
          initialValue=""
          onSave={handleAddName}
          onCancel={() => setNameModal(null)}
        />
      )}
    </CollapsibleSection>
  );
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

function PrivacySection() {
  const { hidden, toggle } = useHideAmounts();
  return (
    <CollapsibleSection title="Privacidad">
      <View style={[styles.row, { borderBottomWidth: 0 }]}>
        <Text style={[styles.rowText, { flex: 1 }]}>Ocultar montos</Text>
        <Switch
          value={hidden}
          onValueChange={toggle}
          trackColor={{ false: colors.border, true: colors.accent }}
          thumbColor={colors.accentText}
        />
      </View>
    </CollapsibleSection>
  );
}

function DataSection() {
  const router = useRouter();
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);

  async function handleBackup() {
    setExporting(true);
    try {
      await shareDatabaseBackup();
    } catch (err) {
      alert('Error al exportar', (err as Error).message);
    } finally {
      setExporting(false);
    }
  }

  function handleImport() {
    alert(
      'Importar base de datos',
      'Esto va a REEMPLAZAR todos los datos actuales por los del archivo que elijas. Se hace un backup automático por si algo falla, pero la acción no se puede deshacer manualmente. ¿Continuar?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Elegir archivo',
          style: 'destructive',
          onPress: async () => {
            setImporting(true);
            try {
              const res = await importDatabase();
              if (res.status === 'canceled') return;
              alert(
                'Base importada',
                'Los datos se cargaron correctamente. Si alguna pantalla no se actualiza, reiniciá la app.',
              );
            } catch (err) {
              alert('Error al importar', (err as Error).message);
            } finally {
              setImporting(false);
            }
          },
        },
      ],
    );
  }

  return (
    <CollapsibleSection title="Datos">
      {/* Par de backup sin pérdida: exportar e importar usan el mismo .db */}
      <TouchableOpacity
        style={styles.row}
        onPress={handleBackup}
        activeOpacity={0.7}
        disabled={exporting}
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.rowText}>⤓  Exportar base de datos (backup)</Text>
          <Text style={styles.rowSubtext}>Archivo .db completo — sirve para restaurar.</Text>
        </View>
        {exporting ? (
          <ActivityIndicator size="small" color={colors.textMuted} />
        ) : (
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        )}
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.row}
        onPress={handleImport}
        activeOpacity={0.7}
        disabled={importing}
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.rowText}>⤒  Importar base de datos</Text>
          <Text style={styles.rowSubtext}>Restaurá desde un backup .db.</Text>
        </View>
        {importing ? (
          <ActivityIndicator size="small" color={colors.textMuted} />
        ) : (
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        )}
      </TouchableOpacity>

      {/* CSV: vista para planilla, NO es un backup */}
      <TouchableOpacity
        style={[styles.row, { borderBottomWidth: 0 }]}
        onPress={() => router.push('/export')}
        activeOpacity={0.7}
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.rowText}>⤓  Exportar a CSV (Excel)</Text>
          <Text style={styles.rowSubtext}>Para abrir en planilla. No restaura datos.</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
      </TouchableOpacity>
    </CollapsibleSection>
  );
}

// ---------------------------------------------------------------------------
// Budgets section — monthly limit per tag
// ---------------------------------------------------------------------------

/** Parses an AR-formatted amount string ("20.000,50") into a number. */
function parseAmount(str: string): number | null {
  const cleaned = str.replace(/[^0-9.,]/g, '').replace(/\./g, '').replace(',', '.');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}

function BudgetSection() {
  const [tags, setTags] = useState<Tag[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [editing, setEditing] = useState<{ tagName: string; current: number } | null>(null);
  const [draft, setDraft] = useState('');

  const load = useCallback(async () => {
    const [t, b] = await Promise.all([listTags(), listBudgets()]);
    setTags(t);
    setBudgets(b);
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const budgetByTag: Record<string, number> = {};
  for (const b of budgets) budgetByTag[b.tag_name.toLowerCase()] = b.amount;

  async function save() {
    if (!editing) return;
    const amount = parseAmount(draft) ?? 0;
    await upsertBudget(editing.tagName, amount);
    setEditing(null);
    setDraft('');
    load();
  }

  return (
    <CollapsibleSection title="Presupuestos">
      <Text style={styles.helpText}>
        Límite mensual de gasto por etiqueta. Un comprobante con varias etiquetas
        cuenta su monto completo en cada una.
      </Text>
      {tags.map((tag) => {
        const amount = budgetByTag[tag.name.toLowerCase()] ?? 0;
        return (
          <TouchableOpacity
            key={tag.id}
            style={styles.row}
            onPress={() => { setEditing({ tagName: tag.name, current: amount }); setDraft(amount > 0 ? String(amount) : ''); }}
            activeOpacity={0.7}
          >
            <Text style={[styles.rowText, { flex: 1 }]}>{tag.name}</Text>
            <Text style={[styles.rowSubtext, amount > 0 && { color: colors.accent, fontWeight: '600' }]}>
              {amount > 0 ? formatMoney(amount) : 'Sin presupuesto'}
            </Text>
          </TouchableOpacity>
        );
      })}

      <Modal visible={!!editing} transparent animationType="fade" onRequestClose={() => setEditing(null)}>
        <KeyboardAvoidingView style={styles.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <TouchableOpacity style={styles.modalBackdropTouchable} activeOpacity={1} onPress={() => setEditing(null)}>
            <TouchableOpacity activeOpacity={1} style={styles.modalBox}>
              <Text style={styles.modalTitle}>Presupuesto — {editing?.tagName}</Text>
              <TextInput
                style={styles.modalInput}
                value={draft}
                onChangeText={setDraft}
                autoFocus
                keyboardType="numeric"
                placeholder="Monto mensual (0 = sin presupuesto)"
                placeholderTextColor={colors.textMuted}
              />
              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.modalBtnCancel} onPress={() => setEditing(null)}>
                  <Text style={styles.modalBtnCancelText}>Cancelar</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.modalBtnSave} onPress={save}>
                  <Text style={styles.modalBtnSaveText}>Guardar</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>
    </CollapsibleSection>
  );
}

// ---------------------------------------------------------------------------
// Recurring reminders section — NEVER auto-creates receipts
// ---------------------------------------------------------------------------

function RecurringSection() {
  const [items, setItems] = useState<RecurringReminder[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [modal, setModal] = useState<{ item?: RecurringReminder } | null>(null);

  const load = useCallback(async () => {
    const [list, t] = await Promise.all([listRecurring(), listTags()]);
    setItems(list);
    setTags(t);
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function afterChange() {
    await scheduleRecurringReminders();
    load();
  }

  async function toggleEnabled(item: RecurringReminder) {
    await updateRecurring(item.id, { enabled: item.enabled ? 0 : 1 });
    afterChange();
  }

  function confirmDelete(item: RecurringReminder) {
    alert('Eliminar recordatorio', `¿Eliminás "${item.label}"?`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Eliminar', style: 'destructive', onPress: async () => { await deleteRecurring(item.id); afterChange(); } },
    ]);
  }

  return (
    <CollapsibleSection title="Gastos recurrentes">
      <Text style={styles.helpText}>
        Te avisa el día del mes que elijas para que cargues el gasto. No crea nada
        solo — vos lo cargás cuando llega el recordatorio.
      </Text>
      {items.map((item) => (
        <View key={item.id} style={styles.row}>
          <TouchableOpacity style={styles.rowLabel} onPress={() => setModal({ item })}>
            <Text style={styles.rowText}>{item.label}</Text>
            <Text style={styles.rowSubtext}>
              día {item.day_of_month}
              {item.amount != null ? ` · ${formatMoney(item.amount)}` : ''}
              {item.tag_name ? ` · ${item.tag_name}` : ''}
            </Text>
          </TouchableOpacity>
          <Switch
            value={item.enabled === 1}
            onValueChange={() => toggleEnabled(item)}
            trackColor={{ false: colors.border, true: colors.accent }}
            thumbColor={colors.accentText}
          />
          <TouchableOpacity onPress={() => confirmDelete(item)} style={styles.trashBtn}>
            <Ionicons name="trash-outline" size={18} color="#ef4444" />
          </TouchableOpacity>
        </View>
      ))}
      <TouchableOpacity style={styles.addBtn} onPress={() => setModal({})}>
        <Ionicons name="add" size={18} color={colors.accent} />
        <Text style={styles.addBtnText}>Nuevo recurrente</Text>
      </TouchableOpacity>

      {modal && (
        <RecurringModal
          tags={tags}
          item={modal.item}
          onClose={() => setModal(null)}
          onSaved={() => { setModal(null); afterChange(); }}
        />
      )}
    </CollapsibleSection>
  );
}

function RecurringModal({
  tags,
  item,
  onClose,
  onSaved,
}: {
  tags: Tag[];
  item?: RecurringReminder;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [label, setLabel] = useState(item?.label ?? '');
  const [amount, setAmount] = useState(item?.amount != null ? String(item.amount) : '');
  const [day, setDay] = useState(item ? String(item.day_of_month) : '1');
  const [tagName, setTagName] = useState<string | null>(item?.tag_name ?? null);

  async function save() {
    const trimmed = label.trim();
    if (!trimmed) { alert('Falta el nombre', 'Poné un nombre para el recordatorio.'); return; }
    const dayNum = parseInt(day, 10);
    if (!Number.isFinite(dayNum) || dayNum < 1 || dayNum > 31) {
      alert('Día inválido', 'El día del mes tiene que estar entre 1 y 31.');
      return;
    }
    const amountNum = parseAmount(amount);
    try {
      if (item) {
        await updateRecurring(item.id, { label: trimmed, amount: amountNum, day_of_month: dayNum, tag_name: tagName });
      } else {
        await createRecurring({ label: trimmed, amount: amountNum, day_of_month: dayNum, tag_name: tagName });
      }
      onSaved();
    } catch (err) {
      alert('Error', (err as Error).message);
    }
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <TouchableOpacity style={styles.modalBackdropTouchable} activeOpacity={1} onPress={onClose}>
          <TouchableOpacity activeOpacity={1} style={styles.modalBox}>
            <Text style={styles.modalTitle}>{item ? 'Editar recurrente' : 'Nuevo recurrente'}</Text>

            <TextInput
              style={styles.modalInput}
              value={label}
              onChangeText={setLabel}
              autoFocus
              placeholder="Nombre (ej: Alquiler)"
              placeholderTextColor={colors.textMuted}
            />
            <TextInput
              style={styles.modalInput}
              value={amount}
              onChangeText={setAmount}
              keyboardType="numeric"
              placeholder="Monto aprox. (opcional)"
              placeholderTextColor={colors.textMuted}
            />
            <TextInput
              style={styles.modalInput}
              value={day}
              onChangeText={setDay}
              keyboardType="numeric"
              placeholder="Día del mes (1–31)"
              placeholderTextColor={colors.textMuted}
            />

            {tags.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tagChipRow}>
                <TouchableOpacity
                  style={[styles.tagChip, tagName === null && styles.tagChipActive]}
                  onPress={() => setTagName(null)}
                >
                  <Text style={[styles.tagChipText, tagName === null && styles.tagChipTextActive]}>Sin etiqueta</Text>
                </TouchableOpacity>
                {tags.map((t) => (
                  <TouchableOpacity
                    key={t.id}
                    style={[styles.tagChip, tagName === t.name && styles.tagChipActive]}
                    onPress={() => setTagName(t.name)}
                  >
                    <Text style={[styles.tagChipText, tagName === t.name && styles.tagChipTextActive]} numberOfLines={1}>
                      {t.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalBtnCancel} onPress={onClose}>
                <Text style={styles.modalBtnCancelText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalBtnSave} onPress={save}>
                <Text style={styles.modalBtnSaveText}>Guardar</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * Sección Captura: resolución a la que se manda la imagen a la IA.
 * 768px ahorra ~45% de tokens; 1024px es más seguro para fotos de papel o
 * dígitos chicos (CUIT/CBU). El ancho usado queda guardado en cada
 * comprobante (visible en Detalle → Procesamiento IA).
 */
function CaptureSection() {
  const [width, setWidth] = useState<SendWidth>(DEFAULT_SEND_WIDTH);

  useFocusEffect(
    useCallback(() => {
      getSendWidth().then(setWidth).catch(() => null);
    }, []),
  );

  async function handleSelect(w: SendWidth) {
    setWidth(w);
    await setSendWidth(w).catch(() => null);
  }

  return (
    <CollapsibleSection title="Captura">
      <Text style={{ fontSize: 13, color: colors.textMuted, paddingVertical: 8, lineHeight: 18 }}>
        Resolución de la imagen que se envía a la IA. 768px gasta ~45% menos
        tokens; 1024px lee mejor dígitos chicos (CUIT/CBU) y fotos de papel.
      </Text>
      <View style={{ flexDirection: 'row', gap: 8, paddingBottom: 8 }}>
        {SEND_WIDTH_OPTIONS.map((w) => {
          const active = width === w;
          return (
            <TouchableOpacity
              key={w}
              onPress={() => handleSelect(w)}
              activeOpacity={0.75}
              style={{
                paddingHorizontal: 16,
                paddingVertical: 8,
                borderRadius: 999,
                backgroundColor: active ? colors.accent : colors.bgInput,
                borderWidth: 1,
                borderColor: active ? colors.accent : colors.border,
              }}
            >
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: '600',
                  color: active ? colors.accentText : colors.textMuted,
                }}
              >
                {w}px{w === 768 ? ' · económico' : ' · preciso'}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </CollapsibleSection>
  );
}

/** Sección Cuenta: visible sólo con Supabase configurado (fase 1). */
function AccountSection() {
  const [email, setEmail] = useState<string | null>(null);
  const [lastSynced, setLastSynced] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const refreshLastSynced = useCallback(() => {
    getLastSyncedAt().then(setLastSynced).catch(() => setLastSynced(null));
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!supabase) return;
      supabase.auth.getUser().then(({ data }) => {
        setEmail(data.user?.email ?? null);
      });
      refreshLastSynced();
    }, [refreshLastSynced]),
  );

  if (!isSupabaseConfigured) return null;

  function handleSignOut() {
    alert('Cerrar sesión', '¿Cerrar la sesión en este dispositivo?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Cerrar sesión',
        style: 'destructive',
        onPress: () => {
          supabase?.auth.signOut();
        },
      },
    ]);
  }

  async function handleSyncNow() {
    setSyncing(true);
    try {
      await runSync();
    } catch (err) {
      alert('Error al sincronizar', (err as Error).message);
    } finally {
      setSyncing(false);
      refreshLastSynced();
    }
  }

  return (
    <CollapsibleSection title="Cuenta">
      {email && (
        <Text style={{ fontSize: 13, color: colors.textMuted, paddingVertical: 8 }}>
          Sesión iniciada como {email}
        </Text>
      )}

      <TouchableOpacity
        onPress={handleSyncNow}
        activeOpacity={0.7}
        disabled={syncing}
        style={{ paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }}
      >
        {syncing && <ActivityIndicator size="small" color={colors.accent} />}
        <Text style={{ fontSize: 14, fontWeight: '600', color: colors.accent }}>
          {syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
        </Text>
      </TouchableOpacity>
      <Text style={{ fontSize: 12, color: colors.textMuted, paddingBottom: 6 }}>
        {lastSynced
          ? `Última sync: ${new Date(lastSynced).toLocaleString('es-AR')}`
          : 'Todavía no se sincronizó en este dispositivo'}
      </Text>

      <TouchableOpacity
        onPress={handleSignOut}
        activeOpacity={0.7}
        style={{ paddingVertical: 10 }}
      >
        <Text style={{ fontSize: 14, fontWeight: '600', color: colors.danger }}>
          Cerrar sesión
        </Text>
      </TouchableOpacity>
    </CollapsibleSection>
  );
}

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.flex}>
      {/* Fixed header — stays above the ScrollView */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <Text style={styles.title}>Ajustes</Text>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
        <PrivacySection />
        <AliasSection />
        <TagSection />
        <BudgetSection />
        <RecurringSection />
        <LookupSection kind="payment_method" title="Métodos de pago" />
        <LookupSection kind="document_type" title="Tipos de documento" />
        <CaptureSection />
        <DataSection />
        <AccountSection />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  // Tag chips (recurring modal)
  tagChipRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 4,
  },
  tagChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.bgInput,
    borderWidth: 1,
    borderColor: colors.border,
    maxWidth: 140,
  },
  tagChipActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  tagChipText: {
    fontSize: 13,
    color: colors.textMuted,
    fontWeight: '500',
  },
  tagChipTextActive: {
    color: colors.accentText,
    fontWeight: '700',
  },
  header: {
    backgroundColor: colors.bg,
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  scroll: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  container: {
    paddingHorizontal: 16,
    paddingBottom: 40,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: colors.text,
    paddingTop: 12,
  },
  section: {
    marginBottom: 12,
    backgroundColor: colors.bgElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  sectionBody: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  rowLabel: {
    flex: 1,
  },
  rowText: {
    fontSize: 15,
    color: colors.text,
  },
  rowSubtext: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2,
  },
  trashBtn: {
    padding: 6,
    marginLeft: 8,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
    alignSelf: 'flex-start',
  },
  addBtnText: {
    fontSize: 14,
    color: colors.accent,
    fontWeight: '600',
  },
  // Modal
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdropTouchable: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBox: {
    backgroundColor: colors.bgElevated,
    borderRadius: 14,
    padding: 24,
    width: '84%',
    gap: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
    backgroundColor: colors.bgInput,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'flex-end',
  },
  modalBtnCancel: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalBtnCancelText: {
    color: colors.textMuted,
    fontWeight: '600',
  },
  modalBtnSave: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: colors.accent,
  },
  modalBtnSaveText: {
    color: colors.accentText,
    fontWeight: '600',
  },
  btnDisabled: {
    opacity: 0.5,
  },
  helpText: {
    fontSize: 12,
    color: colors.textMuted,
    marginBottom: 12,
    lineHeight: 17,
    marginTop: 8,
  },
  aliasBlock: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  aliasNames: {
    paddingLeft: 16,
    paddingBottom: 8,
    gap: 4,
  },
  aliasTagsLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginTop: 10,
    marginBottom: 4,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
  },
  nameText: {
    flex: 1,
    fontSize: 13,
    color: colors.text,
  },
});
