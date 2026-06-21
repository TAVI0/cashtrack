import { useCallback, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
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
import { useHideAmounts } from '../../lib/hideAmounts';
import { importDatabase } from '../../lib/importDb';
import { shareDatabaseBackup } from '../../lib/export';
import { Ionicons } from '@expo/vector-icons';
import {
  listTags,
  createTag,
  updateTag,
  deleteTag,
  type Tag,
} from '../../lib/tagsRepo';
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
  type AliasWithNames,
} from '../../lib/aliasesRepo';

// ---------------------------------------------------------------------------
// CollapsibleSection — reusable accordion wrapper
// ---------------------------------------------------------------------------

interface CollapsibleSectionProps {
  title: string;
  children: React.ReactNode;
}

function CollapsibleSection({ title, children }: CollapsibleSectionProps) {
  const [open, setOpen] = useState(false);

  return (
    <View style={styles.section}>
      <TouchableOpacity
        style={styles.sectionHeader}
        onPress={() => setOpen((v) => !v)}
        activeOpacity={0.7}
      >
        <Text style={styles.sectionTitle}>{title}</Text>
        <Ionicons
          name={open ? 'chevron-down' : 'chevron-forward'}
          size={18}
          color={colors.textMuted}
        />
      </TouchableOpacity>
      {open && <View style={styles.sectionBody}>{children}</View>}
    </View>
  );
}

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
      Alert.alert('Error', (err as Error).message);
    }
  }

  function confirmDelete(item: Tag) {
    Alert.alert(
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
    Alert.alert(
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
      Alert.alert('Error', (err as Error).message);
    }
  }

  async function handleAddName(name: string) {
    if (!nameModal) return;
    await addNameToAlias(nameModal.aliasId, name);
    setNameModal(null);
    load();
  }

  function confirmDeleteAlias(item: AliasWithNames) {
    Alert.alert(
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
        se muestra el alias arriba y el nombre original al lado.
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
      Alert.alert('Error al exportar', (err as Error).message);
    } finally {
      setExporting(false);
    }
  }

  function handleImport() {
    Alert.alert(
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
              Alert.alert(
                'Base importada',
                'Los datos se cargaron correctamente. Si alguna pantalla no se actualiza, reiniciá la app.',
              );
            } catch (err) {
              Alert.alert('Error al importar', (err as Error).message);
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
        <LookupSection kind="payment_method" title="Métodos de pago" />
        <LookupSection kind="document_type" title="Tipos de documento" />
        <DataSection />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: colors.bg,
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
