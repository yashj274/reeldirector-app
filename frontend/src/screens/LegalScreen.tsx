// Public Privacy Policy and Terms of Use pages (no sign-in needed), at /privacy and /terms.
// Plain-language beta documents; have them reviewed by a lawyer before a paid launch.
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { theme } from '@/src/theme';
import { APP_NAME } from '@/src/brand';

export const LEGAL_UPDATED = '11 December 2026';

type Section = { heading: string; body: string[] };

const PRIVACY: Section[] = [
  {
    heading: 'Who we are',
    body: [
      `${APP_NAME} ("we", "us") is an app that helps you plan, film, edit and export short videos with an AI director. This policy explains what data the app collects, why, who it is shared with, and the choices you have.`,
      'Questions or requests: open the app and go to Profile → Send Feedback.',
    ],
  },
  {
    heading: 'What we collect',
    body: [
      'Account details: your name, email address and an encrypted password, used to sign you in.',
      'Your projects: what you type (titles, descriptions, captions, scripts), your settings and edits, and the storyboards the AI writes for you.',
      'Your media: video clips you record or upload, still frames taken from them, environment-scan photos, audio you add, and the reels you export.',
      'Camera and microphone: used only while the camera screen is open and you allow access. Recording happens only when you press record.',
      'Basic technical data: request logs (such as time, error messages and the type of request) kept by our hosting providers to run and secure the service.',
      'Usage events: which screens you open, which features you use and how long things take, so we can fix problems and improve the app. We do not record your screen, your taps or what you type.',
      'Your age confirmation: at sign-up you give your date of birth to confirm you are 18 or older. We keep only the time you confirmed this, not your birth date.',
      'We do not sell your data, show ads, or use your videos to build advertising profiles.',
    ],
  },
  {
    heading: 'How AI features use your data',
    body: [
      'To give guidance, the app sends the relevant parts of your project to an AI model: your description and choices, and small still frames from the camera, your scan or your clips. Full videos are not sent to the AI.',
      'The AI provider is Anthropic (Claude), which processes the data to return a response and, under its commercial terms, does not use it to train its models. If Claude is unavailable and a backup is configured, Google (Gemini) may be used instead, under Google\'s terms for that service.',
      'Voice input on the New Reel screen uses your browser\'s or device\'s built-in speech recognition, which may be processed by the browser or device maker (for example Google or Apple).',
      'AI output can be wrong. Check guidance and ratings before relying on them.',
    ],
  },
  {
    heading: 'Who we share data with',
    body: [
      'We use these service providers to run the app, and only for that purpose: Supabase (sign-in, database and media storage), Render (our application server), Vercel (hosting the web app), Anthropic and Google (AI features), and, when used for rendering, Creatomate or fal.ai (video processing).',
      'Your data may be processed in countries other than your own, such as Singapore and the United States, by these providers.',
      'We may disclose data if required by law, or to protect the safety of users or the service.',
    ],
  },
  {
    heading: 'How long we keep it',
    body: [
      'Projects and media are kept until you delete them or delete your account.',
      'Deleting a project removes it and requests removal of its stored media. Deleting your account permanently removes your account, projects and media from our storage. Backups held by our providers expire on their own schedule.',
    ],
  },
  {
    heading: 'Your choices and rights',
    body: [
      'You can edit or delete any project at any time, and delete your whole account from Profile → Delete account.',
      'You can turn camera and microphone access off in your browser or device settings at any time.',
      'Depending on where you live (for example under India\'s Digital Personal Data Protection Act or the EU GDPR), you may have rights to access, correct or erase your data, or to withdraw consent. Contact us through Send Feedback to use them.',
    ],
  },
  {
    heading: 'People in your videos',
    body: [
      'Only film people who have agreed to be recorded, and do not upload anything that contains sensitive personal information you do not want processed.',
    ],
  },
  {
    heading: 'Children',
    body: [`${APP_NAME} is only for people 18 and older. Sign-up asks for your date of birth, and we do not create accounts for anyone younger. If we learn that an account belongs to someone under 18, we delete it and its data.`],
  },
  {
    heading: 'Security',
    body: ['Data is sent over encrypted connections, media is stored in private storage that only your account can access, and access to our systems is restricted. No service can guarantee perfect security.'],
  },
  {
    heading: 'Changes',
    body: ['We will update this page when our practices change and change the date at the top. Significant changes will be shown in the app.'],
  },
];

const TERMS: Section[] = [
  {
    heading: `Using ${APP_NAME}`,
    body: [
      `By creating an account or using ${APP_NAME} you agree to these terms. ${APP_NAME} is currently in beta: features may change, and the service may sometimes be unavailable.`,
      'You must be at least 18 years old, and you are responsible for keeping your login details safe.',
    ],
  },
  {
    heading: 'Your content',
    body: [
      'You own the videos, audio, text and other content you create or upload. You give us permission to store, process and display it only as needed to run the app for you, including sending parts of it to our AI and rendering providers.',
      'You are responsible for having the rights to everything you upload, including music, and the consent of people you film.',
    ],
  },
  {
    heading: 'Acceptable use',
    body: [
      `Do not use ${APP_NAME} to create or share content that is illegal, sexual content involving minors, harassment, hate, content that infringes someone else's rights, or content that impersonates real people or brands to mislead.`,
      'Do not try to break, overload, reverse-engineer or get around the limits of the service. We may suspend accounts that break these rules.',
    ],
  },
  {
    heading: 'AI features',
    body: ['AI suggestions, storyboards and ratings are generated automatically and can be inaccurate. You decide what to film, publish and rely on.'],
  },
  {
    heading: 'Third-party platforms',
    body: ['When you share a reel to Instagram, TikTok, YouTube or another platform, that platform\'s own terms apply.'],
  },
  {
    heading: 'Disclaimers and liability',
    body: [
      'The service is provided "as is", without warranties of any kind. Keep your own copies of important videos.',
      'To the extent the law allows, we are not liable for indirect or consequential losses, or for loss of content, arising from your use of the service.',
    ],
  },
  {
    heading: 'Ending your use',
    body: [`You can stop using ${APP_NAME} and delete your account at any time from Profile → Delete account.`],
  },
  {
    heading: 'Changes and contact',
    body: ['We may update these terms and will change the date at the top when we do. Questions: Profile → Send Feedback in the app.'],
  },
];

export function LegalPage({ kind }: { kind: 'privacy' | 'terms' }) {
  const router = useRouter();
  const sections = kind === 'privacy' ? PRIVACY : TERMS;
  const title = kind === 'privacy' ? 'Privacy Policy' : 'Terms of Use';
  const back = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  return (
    <View style={styles.root} testID={`legal-${kind}`}>
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <View style={styles.header}>
          <Pressable onPress={back} accessibilityRole="button" accessibilityLabel="Go back" hitSlop={10}>
            <Ionicons name="chevron-back" size={26} color={theme.color.onSurface} />
          </Pressable>
          <Text style={styles.hdrTitle}>{title}</Text>
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          <Text style={styles.updated}>Last updated {LEGAL_UPDATED}</Text>
          {sections.map((section) => (
            <View key={section.heading} style={styles.section}>
              <Text style={styles.heading} accessibilityRole="header">{section.heading}</Text>
              {section.body.map((paragraph, index) => (
                <Text key={index} style={styles.paragraph}>{paragraph}</Text>
              ))}
            </View>
          ))}
          <Pressable onPress={() => router.push(kind === 'privacy' ? '/terms' : '/privacy')} style={styles.link}>
            <Text style={styles.linkText}>{kind === 'privacy' ? 'Read the Terms of Use' : 'Read the Privacy Policy'}</Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.color.surface },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: Platform.OS === 'web' ? 14 : 6, paddingBottom: 10 },
  hdrTitle: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xl },
  body: { padding: 20, paddingBottom: 60 },
  updated: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm },
  section: { marginTop: 22 },
  heading: { fontFamily: theme.font.textBold, color: theme.color.onSurface, fontSize: theme.size.lg, marginBottom: 8 },
  paragraph: { fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.base, lineHeight: 22, marginBottom: 8 },
  link: { marginTop: 24, minHeight: 44, justifyContent: 'center' },
  linkText: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.base },
});
