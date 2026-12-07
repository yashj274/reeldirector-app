import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LANGUAGES, getLanguage, setLanguage, useT } from '@/src/i18n';
import { theme } from '@/src/theme';
import { useGoBack } from '@/src/useGoBack';

export default function SettingsLanguage() {
  const t = useT();
  const goBack = useGoBack('/(tabs)/profile');
  const [sel, setSel] = useState<string>('en');
  useEffect(() => { getLanguage().then(setSel); }, []);

  const save = async (code: string) => {
    setSel(code);
    await setLanguage(code);
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.surface }} testID="settings-language-screen">
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <View style={styles.header}>
          <Pressable onPress={goBack} testID="settings-language-back" accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="chevron-back" size={26} color={theme.color.onSurface} />
          </Pressable>
          <Text style={styles.title}>{t('language')}</Text>
          <View style={{ width: 26 }} />
        </View>
        <FlatList
          data={LANGUAGES}
          keyExtractor={(l) => l.code}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}
          renderItem={({ item }) => {
            const on = sel === item.code;
            return (
              <Pressable style={[styles.row, on && styles.rowOn]} onPress={() => save(item.code)} testID={`settings-lang-${item.code}`}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.name, on && { color: theme.color.brand }]}>{item.native}</Text>
                  <Text style={styles.sub}>{item.name}</Text>
                </View>
                {on && <Ionicons name="checkmark-circle" size={22} color={theme.color.brand} />}
              </Pressable>
            );
          }}
        />
      </SafeAreaView>
    </View>
  );
}
const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12 },
  title: { fontFamily: theme.font.textBold, flex: 1, textAlign: 'center', color: theme.color.onSurface, fontSize: theme.size.lg },
  row: { flexDirection: 'row', padding: 14, borderRadius: theme.radius.md, backgroundColor: theme.color.surface2, marginBottom: 8, borderWidth: 1, borderColor: theme.color.border, alignItems: 'center' },
  rowOn: { borderColor: theme.color.brand, backgroundColor: theme.color.brandTint },
  name: { fontFamily: theme.font.textBold, color: theme.color.onSurface, fontSize: theme.size.lg },
  sub: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm, marginTop: 2 },
});
