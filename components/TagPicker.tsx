/**
 * components/TagPicker.tsx
 * Multi-select tag picker with chip UI and inline tag creation.
 */

import { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Modal,
  StyleSheet,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../lib/theme';
import { listTags, createTag, type Tag } from '../lib/tagsRepo';

interface Props {
  selected: string[];
  onChange: (next: string[]) => void;
  /** Notifica al padre cuando el modal abre/cierra (para que desactive su KAV). */
  onOpenChange?: (open: boolean) => void;
}

export default function TagPicker({ selected, onChange, onOpenChange }: Props) {
  const [modalVisible, setModalVisible] = useState(false);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [loadingTags, setLoadingTags] = useState(false);
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const insets = useSafeAreaInsets();

  async function openModal() {
    setModalVisible(true);
    onOpenChange?.(true);
    setLoadingTags(true);
    try {
      setAllTags(await listTags());
    } finally {
      setLoadingTags(false);
    }
  }

  function closeModal() {
    setModalVisible(false);
    onOpenChange?.(false);
  }

  function removeTag(name: string) {
    onChange(selected.filter((t) => t !== name));
  }

  function toggleTag(name: string) {
    if (selected.includes(name)) {
      onChange(selected.filter((t) => t !== name));
    } else {
      onChange([...selected, name]);
    }
  }

  async function handleCreate() {
    const trimmed = search.trim();
    if (!trimmed) return;
    setCreating(true);
    try {
      const newTag = await createTag({ name: trimmed });
      setAllTags((prev) => [...prev, newTag].sort((a, b) => a.name.localeCompare(b.name)));
      onChange([...selected, newTag.name]);
      setSearch('');
    } catch (err) {
      Alert.alert('Error', (err as Error).message);
    } finally {
      setCreating(false);
    }
  }

  const filtered = allTags.filter((t) =>
    t.name.toLowerCase().includes(search.toLowerCase()),
  );

  const exactMatch = allTags.some(
    (t) => t.name.toLowerCase() === search.trim().toLowerCase(),
  );

  return (
    <View>
      {/* Selected chips */}
      <View style={styles.selectedRow}>
        {selected.map((tag) => (
          <TouchableOpacity
            key={tag}
            style={styles.selectedChip}
            onPress={() => removeTag(tag)}
            activeOpacity={0.75}
          >
            <Text style={styles.selectedChipText}>{tag}</Text>
            <Text style={styles.selectedChipRemove}> ×</Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity
          style={styles.addBtn}
          onPress={openModal}
          activeOpacity={0.75}
        >
          <Text style={styles.addBtnText}>＋ Agregar etiqueta</Text>
        </TouchableOpacity>
      </View>

      {/* Modal */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={closeModal}
      >
        <KeyboardAvoidingView
          style={styles.kav}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <TouchableOpacity
            style={styles.backdrop}
            activeOpacity={1}
            onPress={closeModal}
          >
            <TouchableOpacity activeOpacity={1} style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]}>
              <Text style={styles.sheetTitle}>Etiquetas</Text>

            <TextInput
              style={styles.searchInput}
              value={search}
              onChangeText={setSearch}
              placeholder="Buscar o crear…"
              placeholderTextColor={colors.textMuted}
              autoFocus
            />

            {loadingTags ? (
              <ActivityIndicator color={colors.accent} style={{ marginVertical: 20 }} />
            ) : (
              <ScrollView
                style={styles.listScroll}
                contentContainerStyle={styles.chipGrid}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                {filtered.map((tag) => {
                  const isSelected = selected.includes(tag.name);
                  return (
                    <TouchableOpacity
                      key={tag.id}
                      style={[styles.chip, isSelected && styles.chipSelected]}
                      onPress={() => toggleTag(tag.name)}
                      activeOpacity={0.75}
                    >
                      <Text style={[styles.chipText, isSelected && styles.chipTextSelected]}>
                        {tag.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}

                {search.trim().length > 0 && !exactMatch && (
                  <TouchableOpacity
                    style={[styles.chip, styles.chipCreate]}
                    onPress={handleCreate}
                    disabled={creating}
                    activeOpacity={0.75}
                  >
                    {creating ? (
                      <ActivityIndicator size="small" color={colors.accentText} />
                    ) : (
                      <Text style={styles.chipCreateText}>
                        Crear «{search.trim()}»
                      </Text>
                    )}
                  </TouchableOpacity>
                )}
              </ScrollView>
            )}

            <TouchableOpacity
              style={styles.doneBtn}
              onPress={closeModal}
              activeOpacity={0.75}
            >
              <Text style={styles.doneBtnText}>Listo</Text>
            </TouchableOpacity>
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  selectedRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  selectedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.accent,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  selectedChipText: {
    fontSize: 13,
    color: colors.accentText,
    fontWeight: '600',
  },
  selectedChipRemove: {
    fontSize: 14,
    color: colors.accentText,
    fontWeight: '700',
  },
  addBtn: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: colors.bgInput,
  },
  addBtnText: {
    fontSize: 13,
    color: colors.textMuted,
    fontWeight: '500',
  },
  // Modal
  kav: {
    flex: 1,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.bgElevated,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 36,
    maxHeight: '70%',
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: colors.border,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 14,
  },
  searchInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
    backgroundColor: colors.bgInput,
    marginBottom: 14,
  },
  listScroll: {
    flexGrow: 0,
    maxHeight: 300,
  },
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingBottom: 8,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.bgInput,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipSelected: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  chipText: {
    fontSize: 13,
    color: colors.textMuted,
    fontWeight: '500',
  },
  chipTextSelected: {
    color: colors.accentText,
    fontWeight: '600',
  },
  chipCreate: {
    backgroundColor: colors.statusConfirmedBg,
    borderColor: colors.statusConfirmedText,
  },
  chipCreateText: {
    fontSize: 13,
    color: colors.statusConfirmedText,
    fontWeight: '600',
  },
  doneBtn: {
    marginTop: 16,
    backgroundColor: colors.accent,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  doneBtnText: {
    color: colors.accentText,
    fontWeight: '700',
    fontSize: 16,
  },
});
