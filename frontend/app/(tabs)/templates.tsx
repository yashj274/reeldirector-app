import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api } from '@/src/api';
import { theme } from '@/src/theme';
import { useT } from '@/src/i18n';

export default function Templates() {
  const t = useT();
  const router = useRouter();
  const [items, setItems] = useState<any[]>([]);

  useEffect(() => { api.templates().then(setItems).catch(() => {}); }, []);

  return (
    <View style={styles.root} testID="templates-screen">
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <View style={styles.header}>
          <Text style={styles.title}>{t('templates')}</Text>
          <Text style={styles.sub}>{t('template_subtitle')}</Text>
        </View>
        <FlatList
          data={items}
          keyExtractor={(t) => t.id}
          numColumns={2}
          columnWrapperStyle={{ gap: 12 }}
          contentContainerStyle={{ padding: 20, paddingBottom: 140, gap: 12 }}
          renderItem={({ item }) => (
            <Pressable
              style={styles.tpl}
              onPress={() => router.push({ pathname: '/project/new', params: { template: item.id, mood: item.mood, style: item.style, duration: String(item.duration) } })}
              testID={`templates-card-${item.id}`}
            >
              <Image source={{ uri: item.image }} style={StyleSheet.absoluteFill} contentFit="cover" />
              <LinearGradient colors={[theme.color.transparent, theme.color.glass]} style={StyleSheet.absoluteFill} />
              <View style={styles.tplText}>
                <Text style={styles.tplName}>{t(`template_${item.id}`)}</Text>
                <Text style={styles.tplMeta}>{t(`template_mood_${item.id}`)} · {item.duration}s</Text>
              </View>
            </Pressable>
          )}
        />
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.color.surface },
  header: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12 },
  title: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xxl, letterSpacing: -0.8 },
  sub: { fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.base, marginTop: 4 },
  tpl: { flex: 1, aspectRatio: 0.75, borderRadius: theme.radius.lg, overflow: 'hidden', backgroundColor: theme.color.surface2 },
  tplText: { position: 'absolute', bottom: 14, left: 14, right: 14 },
  tplName: { fontFamily: theme.font.textBold, color: theme.color.white, fontSize: theme.size.lg },
  tplMeta: { fontFamily: theme.font.text, color: theme.color.onVideoMuted, fontSize: theme.size.sm, marginTop: 4, letterSpacing: 1, textTransform: 'uppercase' },
});
