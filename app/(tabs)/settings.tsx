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
  Platform,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  type Category,
} from '../../lib/categoriesRepo';
import {
  listLookups,
  createLookup,
  updateLookup,
  deleteLookup,
  type LookupValue,
} from '../../lib/lookups';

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
      <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={onCancel}>
        <TouchableOpacity activeOpacity={1} style={styles.modalBox}>
          <Text style={styles.modalTitle}>{title}</Text>
          <TextInput
            style={styles.modalInput}
            value={value}
            onChangeText={setValue}
            autoFocus
            placeholder="Nombre…"
            placeholderTextColor="#9ca3af"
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
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Category section
// ---------------------------------------------------------------------------

function CategorySection() {
  const [items, setItems] = useState<Category[]>([]);
  const [modal, setModal] = useState<{ mode: 'add' | 'edit'; item?: Category } | null>(null);

  const load = useCallback(async () => {
    setItems(await listCategories());
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function handleSave(name: string) {
    if (modal?.mode === 'add') {
      await createCategory({ name });
    } else if (modal?.item) {
      await updateCategory(modal.item.id, { name });
    }
    setModal(null);
    load();
  }

  function confirmDelete(item: Category) {
    Alert.alert(
      'Eliminar categoría',
      `¿Eliminás "${item.name}"?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            await deleteCategory(item.id);
            load();
          },
        },
      ],
    );
  }

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Categorías</Text>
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
          title={modal.mode === 'add' ? 'Nueva categoría' : 'Editar categoría'}
          initialValue={modal.item?.name ?? ''}
          onSave={handleSave}
          onCancel={() => setModal(null)}
        />
      )}
    </View>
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
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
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
    </View>
  );
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

export default function SettingsScreen() {
  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
      <Text style={styles.title}>Ajustes</Text>
      <CategorySection />
      <LookupSection kind="payment_method" title="Métodos de pago" />
      <LookupSection kind="payment_type" title="Tipos de operación" />
      <LookupSection kind="document_type" title="Tipos de documento" />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: '#f9fafb',
  },
  container: {
    paddingTop: Platform.OS === 'ios' ? 60 : 40,
    paddingHorizontal: 16,
    paddingBottom: 40,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 24,
  },
  section: {
    marginBottom: 28,
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#374151',
    marginBottom: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  rowLabel: {
    flex: 1,
  },
  rowText: {
    fontSize: 15,
    color: '#111',
  },
  rowSubtext: {
    fontSize: 12,
    color: '#9ca3af',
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
    color: '#2563eb',
    fontWeight: '600',
  },
  // Modal
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBox: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 24,
    width: '84%',
    gap: 16,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 8,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111',
  },
  modalInput: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: '#111',
    backgroundColor: '#f9fafb',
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
    backgroundColor: '#f3f4f6',
  },
  modalBtnCancelText: {
    color: '#374151',
    fontWeight: '600',
  },
  modalBtnSave: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#2563eb',
  },
  modalBtnSaveText: {
    color: '#fff',
    fontWeight: '600',
  },
  btnDisabled: {
    opacity: 0.5,
  },
});
