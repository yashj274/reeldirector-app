// Ship only the font weights used by the editor, rather than whole font packages.
export const EDITOR_FONT_ASSETS = {
  Inter_700Bold: require('../../assets/fonts/editor/Inter_700Bold.ttf'),
  Montserrat_700Bold: require('../../assets/fonts/editor/Montserrat_700Bold.ttf'),
  SpaceGrotesk_700Bold: require('../../assets/fonts/editor/SpaceGrotesk_700Bold.ttf'),
  BebasNeue_400Regular: require('../../assets/fonts/editor/BebasNeue_400Regular.ttf'),
  Anton_400Regular: require('../../assets/fonts/editor/Anton_400Regular.ttf'),
  ArchivoBlack_400Regular: require('../../assets/fonts/editor/ArchivoBlack_400Regular.ttf'),
  Fraunces_400Regular: require('../../assets/fonts/editor/Fraunces_400Regular.ttf'),
  PlayfairDisplay_400Regular: require('../../assets/fonts/editor/PlayfairDisplay_400Regular.ttf'),
  DMSerifDisplay_400Regular: require('../../assets/fonts/editor/DMSerifDisplay_400Regular.ttf'),
  Caveat_400Regular: require('../../assets/fonts/editor/Caveat_400Regular.ttf'),
  PermanentMarker_400Regular: require('../../assets/fonts/editor/PermanentMarker_400Regular.ttf'),
};

// Loaded on demand (text tool open, or a project uses one): they add ~3.6 MB.
export const LAZY_FONT_ASSETS = {
  InstrumentSerif_400Regular: require('../../assets/fonts/editor/InstrumentSerif_400Regular.ttf'),
  BodoniModa_700Bold: require('../../assets/fonts/editor/BodoniModa_700Bold.ttf'),
  GreatVibes_400Regular: require('../../assets/fonts/editor/GreatVibes_400Regular.ttf'),
  SpaceMono_700Bold: require('../../assets/fonts/editor/SpaceMono_700Bold.ttf'),
  PressStart2P_400Regular: require('../../assets/fonts/editor/PressStart2P_400Regular.ttf'),
  BarlowCondensed_800ExtraBold: require('../../assets/fonts/editor/BarlowCondensed_800ExtraBold.ttf'),
  BowlbyOne_400Regular: require('../../assets/fonts/editor/BowlbyOne_400Regular.ttf'),
  Kanit_800ExtraBold: require('../../assets/fonts/editor/Kanit_800ExtraBold.ttf'),
  Sora_700Bold: require('../../assets/fonts/editor/Sora_700Bold.ttf'),
  KaushanScript_400Regular: require('../../assets/fonts/editor/KaushanScript_400Regular.ttf'),
  Poppins_600SemiBold: require('../../assets/fonts/editor/Poppins_600SemiBold.ttf'),
  DMSans_700Bold: require('../../assets/fonts/editor/DMSans_700Bold.ttf'),
  Outfit_700Bold: require('../../assets/fonts/editor/Outfit_700Bold.ttf'),
  Manrope_800ExtraBold: require('../../assets/fonts/editor/Manrope_800ExtraBold.ttf'),
  Oswald_700Bold: require('../../assets/fonts/editor/Oswald_700Bold.ttf'),
  BricolageGrotesque_800ExtraBold: require('../../assets/fonts/editor/BricolageGrotesque_800ExtraBold.ttf'),
  Syne_800ExtraBold: require('../../assets/fonts/editor/Syne_800ExtraBold.ttf'),
  Unbounded_700Bold: require('../../assets/fonts/editor/Unbounded_700Bold.ttf'),
  RubikMonoOne_400Regular: require('../../assets/fonts/editor/RubikMonoOne_400Regular.ttf'),
  Righteous_400Regular: require('../../assets/fonts/editor/Righteous_400Regular.ttf'),
  Monoton_400Regular: require('../../assets/fonts/editor/Monoton_400Regular.ttf'),
  Shrikhand_400Regular: require('../../assets/fonts/editor/Shrikhand_400Regular.ttf'),
  AbrilFatface_400Regular: require('../../assets/fonts/editor/AbrilFatface_400Regular.ttf'),
  Bungee_400Regular: require('../../assets/fonts/editor/Bungee_400Regular.ttf'),
  Pacifico_400Regular: require('../../assets/fonts/editor/Pacifico_400Regular.ttf'),
  Lobster_400Regular: require('../../assets/fonts/editor/Lobster_400Regular.ttf'),
  Fredoka_700Bold: require('../../assets/fonts/editor/Fredoka_700Bold.ttf'),
  Baloo2_800ExtraBold: require('../../assets/fonts/editor/Baloo2_800ExtraBold.ttf'),
  Comfortaa_700Bold: require('../../assets/fonts/editor/Comfortaa_700Bold.ttf'),
  DancingScript_700Bold: require('../../assets/fonts/editor/DancingScript_700Bold.ttf'),
  CormorantGaramond_700Bold: require('../../assets/fonts/editor/CormorantGaramond_700Bold.ttf'),
  LibreBaskerville_700Bold: require('../../assets/fonts/editor/LibreBaskerville_700Bold.ttf'),
};

/** Load some or all on-demand fonts (by expo family name). Never throws. */
export async function loadLazyFonts(names?: string[]) {
  const { loadAsync, isLoaded } = await import('expo-font');
  const wanted = Object.entries(LAZY_FONT_ASSETS).filter(([name]) => (!names || names.includes(name)) && !isLoaded(name));
  if (!wanted.length) return false;
  try {
    await loadAsync(Object.fromEntries(wanted));
    return true;
  } catch {
    return false;
  }
}
