import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { useEffect, useState } from 'react';

export const LANGUAGES = [
  { code: 'en', name: 'English', native: 'English' },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी' },
  { code: 'hinglish', name: 'Hinglish', native: 'Hinglish' },
  { code: 'te', name: 'Telugu', native: 'తెలుగు' },
  { code: 'ta', name: 'Tamil', native: 'தமிழ்' },
  { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ' },
  { code: 'ml', name: 'Malayalam', native: 'മലയാളം' },
  { code: 'mr', name: 'Marathi', native: 'मराठी' },
  { code: 'bn', name: 'Bengali', native: 'বাংলা' },
  { code: 'gu', name: 'Gujarati', native: 'ગુજરાતી' },
  { code: 'pa', name: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  { code: 'es', name: 'Spanish', native: 'Español' },
  { code: 'fr', name: 'French', native: 'Français' },
  { code: 'de', name: 'German', native: 'Deutsch' },
  { code: 'ar', name: 'Arabic', native: 'العربية' },
  { code: 'ja', name: 'Japanese', native: '日本語' },
  { code: 'ko', name: 'Korean', native: '한국어' },
  { code: 'zh', name: 'Chinese', native: '中文' },
];

/**
 * The speech-recognition language for voice typing in each app language. Hinglish uses
 * Indian English: it writes in English letters and understands Hindi words mixed in,
 * the way people type Hinglish.
 */
const SPEECH_LOCALES: Record<string, string> = {
  hi: 'hi-IN', hinglish: 'en-IN', te: 'te-IN', ta: 'ta-IN', kn: 'kn-IN', ml: 'ml-IN', mr: 'mr-IN', bn: 'bn-IN',
  gu: 'gu-IN', pa: 'pa-IN', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', ar: 'ar-SA', ja: 'ja-JP', ko: 'ko-KR', zh: 'zh-CN',
};
export function speechLocale(code: string, deviceLocale?: string): string {
  if (SPEECH_LOCALES[code]) return SPEECH_LOCALES[code];
  return deviceLocale && /^en\b/i.test(deviceLocale) ? deviceLocale : 'en-IN';
}

const STRINGS: Record<string, Record<string, string>> = {
  en: {
    welcome_back: 'Welcome back', new_reel: 'New Reel', dashboard: 'Home',
    projects: 'Projects', templates: 'Templates', profile: 'Profile',
    start_shooting: 'Start shooting', 
    prepare_scenes: 'Preparing all scenes…',
    reel_ready: 'Your reel is ready!',
    choose_language: 'Choose your language', language_subtitle: 'You can change it anytime in Settings.',
    continue: 'Continue', signin_subtitle: 'Sign in to keep directing.', email: 'Email', password: 'Password',
    forgot_password: 'Forgot password?', sign_in: 'Sign in', new_here: 'New here?', create_account: 'Create an account',
    create_account_title: 'Create account', signup_subtitle: 'Your first reel is 60 seconds away.', full_name: 'Full name',
    have_account: 'Have an account?', send_reset_link: 'Send reset link', reset_password: 'Reset password',
    new_password: 'New password', update_password: 'Update password', 
    type_of_shoot: 'Type of shoot', mood: 'Mood', duration: 'Duration', ai_picks: 'AI picks', platform: 'Platform',
    new_reel_question: 'What do you want to make?', new_reel_question_sub: 'Describe it in a sentence or two. The AI plans the shots, style and length for you.',
    give_reel_name_optional: 'Name (optional)', voice_start: 'Speak your idea', voice_stop: 'Stop listening', voice_listening: 'Listening… speak your idea, then tap stop.',
    use_example: 'Use example', ai_length: 'AI length', picked_by_ai: 'AI picked', picked_template: 'From template', picked_your_style: 'Your style', picked_yours: 'Your choices',
    picked_hint_empty: 'Describe your reel and the AI will choose these for you.', picked_hint_ready: 'Looks good? Create your plan, or tap Customize to change anything.',
    picked_hint_fallback: 'Quick suggestion based on your words. Tap Customize to adjust.', customize: 'Customize', done: 'Done', create_reel_plan: 'Create my reel plan',
    purpose_label: 'What is it for?', purpose_hint: 'Describe what the video should show and why you are making it.',
    ai_setup_thinking: 'AI is matching the shoot type, style, and mood to your idea…',
    
    purpose_placeholder: 'Describe your project and we’ll shape the perfect reel for it…',
    purpose_required: 'Add a little more detail so the AI can plan your story (at least 10 characters).',
    target_audience: 'Target audience (optional)', 
    custom_script: 'Your custom script', scene_scan_label: 'AI environment scan', scene_elements: 'Seen in your space', storyboard: 'Storyboard',
    no_purpose: 'No purpose set', generate_storyboard: 'Generate AI storyboard',
    directing_your_shoot: 'Directing your shoot…', preview_final_reel: 'Preview final reel',
    edit_video_export: 'Edit video & export',
    scan_fallback: 'Automatic scan was unavailable; the script uses your description.',
    
    
    
    
    
    
    soundtrack: 'Soundtrack', 
    resolution: 'Resolution',
    rendering_video: 'Rendering your video…', saving: 'Saving…',
    reel_name_example: 'Example: Sunset rooftop', audience_example: 'Example: families, students, food lovers', custom: 'Custom',
    move_static: 'Hold still', move_pan_left: 'Turn slowly left', move_pan_right: 'Turn slowly right', move_tilt_up: 'Point the phone up slowly',
    move_tilt_down: 'Point the phone down slowly', move_dolly_in: 'Move closer', move_dolly_out: 'Step back',
    move_tracking: 'Follow the subject', move_orbit: 'Circle the subject', move_reveal: 'Slide aside to reveal', move_handheld: 'Move gently',
    email_reset_copy: 'Enter your account email and we’ll send you a secure reset link.',
    choose_password_copy: 'Choose a new password for your account.', password_reset_expired: 'This password reset link has expired. Request a new one.',
    password_min_error: 'Use at least 8 characters for your password.', password_mismatch: 'The passwords do not match.',
    reset_email_required: 'Enter the email address for your account.', reset_email_sent: 'If an account uses that email, a password reset link is on its way.',
    password_changed: 'Your password has been changed. You can now sign in.',
    rating_unavailable: 'Automatic shot rating is unavailable right now. Your clip is saved for review.',
    rating_pending: 'AI is rating this shot…', saving_clip: 'Saving your clip…',
    dashboard_hello: 'Hey {name}', dashboard_hello_there: 'Hey there', ready_magic: 'Ready to make magic?', start_new_reel: 'Start a new reel',
    ai_plans_directs_edits: 'AI plans, directs, and edits for you.', cinematic_templates: 'Cinematic Templates',
    recent_projects: 'Recent projects', see_all: 'See all', first_masterpiece: 'Your first masterpiece is one tap away.',
    try_again: 'Try again', sign_in_again: 'Sign in again', 
    preferences: 'Preferences', account: 'Account', support: 'Support', language: 'Language', editing_style: 'Editing style',
    creator_skill_level: 'How much filming experience do you have?', skill_help: 'You can change this anytime. Beginner is the default.',
    my_creator_style: 'My creator style', creator_style_help: 'Your choices and recent reels help personalize new shot plans.',
    preferred_duration: 'Usual reel length', reset_style_profile: 'Reset style profile', reset_style_confirm: 'Clear learned choices and return to the default style?', reset: 'Reset',
    creator_style_learned: 'Learned from {count} reels: {category}, {goal}, {pacing} pace, {text} on-screen text. Familiar moves: {movements}.',
    creator_style_empty: 'Your style will learn from reels you create. You can set a look and length now.', not_enough_data: 'still learning',
    create_in_my_style: 'Create in My Style', create_in_my_style_help: 'Use your saved look and choices for this reel.',
    more_options: 'More options', fewer_options: 'Fewer options',
    style_cinematic: 'Cinematic', style_fast_pace: 'Fast paced', style_minimal: 'Clean', style_editorial: 'Editorial', style_luxury: 'Luxury', style_action: 'Action',
    goal_storytelling: 'storytelling', goal_showcase: 'showcase', goal_sales: 'sales', goal_education: 'education',
    goal_entertainment: 'entertainment', goal_memory: 'memories', goal_brand_awareness: 'brand building',
    pacing_relaxed: 'relaxed', pacing_balanced: 'balanced', pacing_fast: 'fast',
    text_amount_minimal: 'minimal', text_amount_some: 'some', text_amount_more: 'more',
    beginner: 'Beginner', creator: 'Creator', pro: 'Pro',
    phase_hook: 'Hook', phase_detail: 'Detail', phase_action: 'Action', phase_hero: 'Hero', phase_cta: 'Ending',
    shot_current: 'Current', shot_done: 'Done', shot_upcoming: 'Upcoming', shot_retake: 'Retake', shot_skipped: 'Skipped', shot_plan: 'Shot plan',
    skip_shot: 'Skip this shot', include_shot: 'Include this shot',
    storyboard_preserved: 'AI could not update the plan. Your saved storyboard and clips are unchanged.',
    all_shots_skipped: 'All shots are skipped. Include one to start filming.',
    subscription: 'Subscription', downloads: 'Downloads', notifications: 'Notifications', help_faq: 'Help & FAQ',
    send_feedback: 'Send Feedback', privacy: 'Privacy', log_out: 'Log out', home: 'Home', all_projects: 'Projects',
    make_first_reel: 'Make your first reel', no_projects_title: 'No reels yet', no_projects_sub: 'Describe an idea and the AI director plans every shot for you.',
    film_this_shot: 'Film this shot', preview_edit_clip: 'Preview and edit this clip', rescan_location: 'Rescan location',
    continue_shooting_n: 'Continue: film shot {n}', edit_with_n_clips: 'Edit with {n} clips', show_more: 'Show more', show_less: 'Show less', edit_shots: 'Edit shots',
    privacy_policy: 'Privacy Policy', terms_of_use: 'Terms of Use', delete_account: 'Delete account',
    delete_account_body: 'This permanently deletes your account, all your projects, clips and exported reels. It cannot be undone. Download any reels you want to keep first.',
    delete_account_type: 'Type DELETE to confirm', delete_account_forever: 'Delete my account forever', agree_terms: 'By creating an account you agree to the',
    and_word: 'and',
    example_cafe: 'Cafe opening', example_cafe_text: 'A 20-second reel for our cafe opening: latte art, fresh pastries and our first happy customers.',
    example_wedding: 'Wedding highlights', example_wedding_text: 'Highlight reel of my sister\'s wedding: getting ready in the morning, the first dance and the emotional goodbye at night.',
    example_product: 'Product launch', example_product_text: 'A 15-second launch reel for our new product: close-up details, how it works, and a clear call to buy.',
    example_gym: 'Gym hype', example_gym_text: 'A fast, high-energy gym reel of my workout: heavy lifts, sweat, and a strong finish.',
    continue_with_google: 'Continue with Google', continue_with_apple: 'Continue with Apple', or_use_email: 'or use email',
    social_sign_in_failed: 'Sign-in did not finish. Please try again.',
    share_now: 'Share now', preparing_video: 'Preparing…', share_ready_title: 'Your video is ready to share',
    share_ready_body: 'Tap Share once more to post it to Instagram, TikTok, WhatsApp or anywhere else.',
    share_unsupported_title: 'Video saved', share_unsupported_body: 'This browser cannot share video files, so the reel was downloaded instead. Upload it from your device, or open the app on your phone to share it directly.',
    allow_microphone: 'Allow the microphone in your browser to record with sound',
    countdown_3s: '3s timer', countdown_hint: 'Get ready… tap the button to cancel', start_recording: 'Start recording', stop_recording: 'Stop recording', cancel_countdown: 'Cancel countdown',
    continue_your_reel: 'Continue your reel', continue_next_plan: 'Next: plan your shots', continue_next_edit: 'All shots done. Next: edit and export',
    continue_next_shoot: '{done} of {total} shots filmed. Keep going!',
    project_status_draft: 'Draft', project_status_storyboarded: 'Script ready', project_status_shooting: 'In progress',
    project_status_exported: 'Exported', edit_this_video: 'Edit this video',
    delete_project: 'Delete project', delete_project_confirm: 'Delete “{title}”? Its clips, soundtrack, and exports will also be deleted.',
    delete_project_action: 'Delete', delete_project_failed: 'Could not delete this project. Please try again.',
    edit_video_features: 'Trim clips · filters · text & fonts · sound', duration_label: 'Duration', aspect_label: 'Aspect',
    size_label: 'Size', style_label: 'Style', music_label: 'Music', captions_label: 'Captions', render_label: 'Render',
    none: 'None', on: 'On', off: 'Off', content: 'Content', download: 'Download', saved_to_cloud: 'Saved to cloud',
    save_project: 'Save project', change_regenerate: 'Change & Regenerate', change_music: 'Change music', change_style: 'Change style',
    regenerate: 'Regenerate', edit_again: 'Edit again', music_library: 'Music library',
    continue_with_email: 'Continue with email', last_used: 'Last used',
    age_title: 'One quick check', age_birth_label: 'Date of birth', age_birth_placeholder: 'Date of birth (DD/MM/YYYY)', age_birth_hint: 'ReelDirector is for people 18 and older. We only keep that you confirmed this, not your birth date.', age_enter_birth_date: 'Enter your date of birth as DD/MM/YYYY.', age_under_18_title: 'Sorry, you need to be 18', age_under_18: 'ReelDirector is only for people 18 and older for now, so we can’t create an account for you.', ok_word: 'OK',
    voice_permission_needed: 'Allow the microphone and speech recognition in your phone’s Settings to speak your idea.',
    start_mode_shoot: 'Film it with the AI director', start_mode_shoot_hint: 'AI plans the shots and guides your camera', start_mode_upload: 'I already have clips', start_mode_upload_hint: 'Describe it, upload your videos, AI edits the reel', upload_next: 'Next: choose your clips', upload_title: 'Your clips', upload_add: 'Choose videos', upload_add_more: 'Add more', upload_hint: 'Pick up to 20 videos. AI finds the best moments and edits them into a reel.', upload_start: 'Upload and edit for me', upload_progress: 'Uploading {done} of {total}…', upload_too_many: 'Pick up to 20 clips.', upload_failed: 'Some clips could not be uploaded. Try again.', upload_remove: 'Remove', upload_too_big: 'This video is too big (over 500 MB). Trim it first.',
    edit_again_editor: 'Reel editor', edit_again_editor_hint: 'Trim, transitions, text, music, effects',
    edit_again_storyboard: 'Storyboard', edit_again_storyboard_hint: 'Change or reshoot the shots', export_for: 'Export for', more_formats: 'More formats',
    play: 'Play', pause: 'Pause', full: 'Full', share: 'Share', export_other_format: 'Export in another format',
    loading_reel: 'Loading your reel…', could_not_open_reel: 'Could not open this reel',
    project_unavailable: 'The project is unavailable.', go_back: 'Go back', video_saved: 'Video saved',
    reel_saved_library: 'Your finished reel is in your photo library.', save_video_failed: 'Could not save video',
    
    camera_https_copy: 'This local link cannot open a live camera. Use the button below to record with your phone camera or choose a saved clip.',
    phone_camera_clip_ready: 'Phone camera clip ready', record_or_choose_video: 'Record or choose a video',
    open_live_camera: 'Open live camera', live_camera: 'Live camera preview', 
    shot_counter: 'SHOT {current}/{total}', 
    stabilized_mode: 'Stabilized',
    grid: 'Grid', flip_camera: 'Flip camera',
    confirm_new_password: 'Confirm new password',
    request_another_link: 'Request another link', could_not_update_password: 'Could not update your password. Please try again.',
    use_your_audio: 'Use your own audio', current_music_mix: 'Your music will be mixed with the sound recorded by the camera.',
    import_audio_mix: 'Import an audio file to mix it with your recorded clips.', pause_preview: 'Pause preview', preview: 'Preview',
    remove: 'Remove', choose_different_audio: 'Choose a different audio file', choose_audio_file: 'Choose audio file',
    audio_file_note: 'Supports common audio files up to 25 MB. Camera audio remains in the final video.', apply_render_video: 'Apply & render video',
    custom_shoot_type: 'Custom shoot type', custom_shoot_help: 'AI will adapt the storyboard to your idea.',
    custom_shoot_example: 'Example: Birthday Party, Bike Ride, College Fest', cancel: 'Cancel', add: 'Add',
    shoot_type_wedding: 'Wedding', shoot_type_travel: 'Travel', shoot_type_food: 'Food', shoot_type_fashion: 'Fashion',
    shoot_type_gym: 'Gym', shoot_type_product: 'Product', shoot_type_real_estate: 'Real estate', shoot_type_cafe: 'Cafe',
    shoot_type_restaurant: 'Restaurant', shoot_type_event: 'Event', shoot_type_documentary: 'Documentary',
    shoot_type_business: 'Business', shoot_type_lifestyle: 'Lifestyle', shoot_type_daily_vlog: 'Daily vlog',
    shoot_type_social_media: 'Social media', shoot_type_cinematic: 'Cinematic', shoot_type_other: 'Other', mood_cinematic: 'Cinematic',
    mood_emotional: 'Emotional', mood_energetic: 'Energetic', mood_luxury: 'Luxury', mood_minimal: 'Minimal', mood_warm: 'Warm',
    template_wedding: 'Wedding Cinema', template_travel: 'Travel Vlog', template_food: 'Food Cinematic',
    template_fashion: 'Fashion Editorial', template_gym: 'Gym Motivation', template_real_estate: 'Real Estate',
    template_product: 'Product Showcase', template_viral: 'Viral Reel',
    template_mood_wedding: 'Emotional • Romantic', template_mood_travel: 'Adventure • Wide',
    template_mood_food: 'Warm • Macro', template_mood_fashion: 'Bold • Editorial',
    template_mood_gym: 'High Energy', template_mood_real_estate: 'Luxury • Spacious',
    template_mood_product: 'Clean • Premium', template_mood_viral: 'Fast • Bold',
    customize_storyboard: 'Customize storyboard', save: 'Save', description_label: 'Description', add_scene: 'Add scene',
    regenerate_scene: 'Regenerate scene', optional_ai_notes: 'Optional notes to steer the AI.',
    regen_notes_example: 'Example: more dramatic, add golden hour light', new_shot: 'New Shot',
    describe_shot: 'Describe this shot', hold_camera_steady: 'Hold camera steady',
    shot_size_extreme_wide: 'Extreme wide', shot_size_wide: 'Wide', shot_size_medium: 'Medium',
    shot_size_close_up: 'Close-up', shot_size_extreme_close_up: 'Extreme close-up',
    template_subtitle: 'Pick a look. AI handles the rest.',
    environment_scan: 'AI environment scan', scan_explainer: 'Scan the place you will film. The AI will use the scene and your description to write a custom shot plan.',
    camera_access_needed: 'Camera access needed', scan_permission: 'Allow camera access to scan the filming environment.', starting_camera: 'Starting camera…',
    grant_access: 'Grant access', scan_start: 'Start scan', scan_stop: 'Stop scan & analyze',
    scan_capture_hint: 'Pan slowly around the space. The scan keeps 6–8 sharp, different angles.', 
    scan_angles_progress: '{count} of {total} angles', scan_pan_hint: 'Pan slowly to the right', scan_slow_down: 'Too blurry. Slow down a little.',
    scan_keep_panning: 'Same view. Keep panning.', scan_found: 'What I found', scan_best_spots: 'Best spots to film', scan_watch_out: 'Watch out for',
    scan_light: 'Light', scan_backgrounds: 'Best backgrounds',
    analyzing_scene: 'Analyzing scene…', scene_analyzed: 'Scene analyzed',
    scan_again: 'Scan again',
    generate_script: 'Use scan & write my script', skip_scan: 'Continue without a scan',
    move_guide: 'Movement guide', live_director: 'Live director',
    director_checking: 'Finding the best shot in this scene…', director_refresh: 'Get another direction',
    flashlight: 'Flashlight', brightness: 'Brightness',
    zoom: 'Zoom', zoom_unavailable: 'This camera cannot change zoom right now.', brightness_up: 'Increase brightness', brightness_down: 'Decrease brightness',
    exposure: 'Exposure', framing: 'Framing', stability: 'Stability', clip_saved: 'Clip saved',
    great_shot: 'Great shot!', retake_suggested: 'Retake suggested', retake_required: 'Retake required',
    edit_this_clip: 'Edit this clip',
    keep: 'Keep', sharpness: 'Sharpness', shot_match: 'Shot match', sound_on: 'Turn sound on', sound_off: 'Turn sound off',
    ai_checking_framing: 'Measured on your phone · AI is checking the framing…',
    review_details: 'Show scores and tips',
    review_hide_details: 'Hide scores',
    ai_review_unavailable: 'Measured on your phone · AI framing check unavailable',
    removing_take: 'Removing that take…', clip_save_failed: 'This clip did not upload. Check your connection.',
    tip_blurry: 'The clip is blurry. Tap to focus and hold still before you start.',
    tip_soft_focus: 'Slightly soft. Tap your subject to focus and wipe the lens.',
    tip_too_dark: 'Too dark. Face a window or add light, or raise brightness.',
    tip_too_bright: 'Too bright. Lower brightness or move out of direct sun.',
    tip_blown_highlights: 'Bright areas are blown out. Lower brightness a little.',
    tip_crushed_shadows: 'Shadows are crushed. Add light to the subject.',
    tip_flat_light: 'The light looks flat. Turn your subject toward the light.',
    tip_shaky: 'Too shaky. Use both hands, elbows in, and move slowly.',
    tip_slightly_shaky: 'A little shaky. Brace your elbows and breathe out as you film.',
    retake: 'Retake', finish_edit: 'Finish & edit',
    camera_movement_unavailable: 'This browser cannot control the flashlight on this device.',
    translation_loading: 'Preparing your language… the first time takes up to a minute.', translation_failed: 'Your language could not load yet, so some labels are in English.',
    local_recovery_pending: 'Your latest changes are saved on this device and will sync when you are back online.',
    local_recovery_offline: 'Showing the copy saved on this device. Reconnect to refresh your project and clips.',
    local_recovery_conflict: 'This project changed on another device. Your latest changes are safe on this device but need help to sync.',
    project_load_failed: 'Could not open this project. Check your connection and try again.',
    sync_try_again: 'Try again',
  },
  hi: {
    welcome_back: 'वापस स्वागत है', new_reel: 'नया रील', dashboard: 'होम',
    projects: 'प्रोजेक्ट्स', templates: 'टेम्पलेट्स', profile: 'प्रोफ़ाइल',
    start_shooting: 'शूटिंग शुरू करें', prepare_scenes: 'सभी दृश्य तैयार हो रहे हैं…',
    reel_ready: 'आपकी रील तैयार है!',
    choose_language: 'अपनी भाषा चुनें', language_subtitle: 'आप इसे सेटिंग्स में कभी भी बदल सकते हैं।',
    continue: 'जारी रखें', signin_subtitle: 'निर्देशन जारी रखने के लिए साइन इन करें।', email: 'ईमेल', password: 'पासवर्ड',
    forgot_password: 'पासवर्ड भूल गए?', sign_in: 'साइन इन', new_here: 'नए हैं?', create_account: 'खाता बनाएँ',
    create_account_title: 'खाता बनाएँ', signup_subtitle: 'आपकी पहली रील बस 60 सेकंड दूर है।', full_name: 'पूरा नाम',
    have_account: 'पहले से खाता है?', send_reset_link: 'रीसेट लिंक भेजें', reset_password: 'पासवर्ड रीसेट करें',
    new_password: 'नया पासवर्ड', update_password: 'पासवर्ड अपडेट करें', 
    type_of_shoot: 'शूट का प्रकार', mood: 'मूड', duration: 'अवधि', ai_picks: 'AI चुनेगा', platform: 'प्लेटफ़ॉर्म',
    purpose_label: 'यह वीडियो किसलिए है?', purpose_hint: 'बताएँ कि वीडियो में क्या दिखाना है और आप इसे क्यों बना रहे हैं।',
    target_audience: 'लक्षित दर्शक (वैकल्पिक)', environment_scan: 'AI से जगह स्कैन करें',
    custom_script: 'आपकी खास स्क्रिप्ट', scene_scan_label: 'AI से जगह स्कैन करें', scene_elements: 'आपकी जगह में दिखा', storyboard: 'शॉट योजना',
    no_purpose: 'कोई उद्देश्य नहीं दिया गया', generate_storyboard: 'AI शॉट योजना बनाएँ',
    directing_your_shoot: 'शूट की योजना बन रही है…', preview_final_reel: 'अंतिम रील देखें',
    edit_video_export: 'वीडियो एडिट और एक्सपोर्ट',
    scan_fallback: 'ऑटोमैटिक स्कैन उपलब्ध नहीं था; स्क्रिप्ट आपके विवरण पर आधारित है।',
    
    scan_explainer: 'जहाँ फिल्माना है उसे स्कैन करें। AI दृश्य और आपके विवरण से खास शॉट योजना बनाएगा।',
    camera_access_needed: 'कैमरा एक्सेस ज़रूरी है', scan_permission: 'फिल्माने की जगह स्कैन करने के लिए कैमरा अनुमति दें।', starting_camera: 'कैमरा शुरू हो रहा है…',
    grant_access: 'अनुमति दें', scan_start: 'स्कैन शुरू करें', scan_stop: 'स्कैन रोकें और विश्लेषण करें',
    scan_capture_hint: 'कैमरा धीरे-धीरे पूरी जगह में घुमाएँ। स्कैन 6–8 साफ़, अलग-अलग एंगल रखेगा।', 
    scan_angles_progress: '{total} में से {count} एंगल', scan_pan_hint: 'धीरे-धीरे दाईं ओर घुमाएँ', scan_slow_down: 'धुंधला है। थोड़ा धीरे घुमाएँ।',
    scan_keep_panning: 'यही दृश्य है। घुमाते रहें।', scan_found: 'मुझे क्या मिला', scan_best_spots: 'फिल्माने की सबसे अच्छी जगहें', scan_watch_out: 'इनसे बचें',
    scan_light: 'रोशनी', scan_backgrounds: 'सबसे अच्छे बैकग्राउंड',
    analyzing_scene: 'दृश्य का विश्लेषण हो रहा है…',
    scene_analyzed: 'दृश्य का विश्लेषण पूरा', 
    creator_skill_level: 'फिल्म बनाने का आपका अनुभव कितना है?', skill_help: 'आप इसे कभी भी बदल सकते हैं। शुरुआत के लिए Beginner चुनें।',
    beginner: 'शुरुआती', creator: 'क्रिएटर', pro: 'प्रो',
    phase_hook: 'शुरुआत', phase_detail: 'बारीकी', phase_action: 'एक्शन', phase_hero: 'मुख्य दृश्य', phase_cta: 'अंत',
    shot_current: 'अभी', shot_done: 'पूरा', shot_upcoming: 'आगे', shot_retake: 'फिर लें', shot_skipped: 'छोड़ा गया', shot_plan: 'शॉट योजना',
    skip_shot: 'यह शॉट छोड़ें', include_shot: 'यह शॉट शामिल करें',
    storyboard_preserved: 'AI योजना अपडेट नहीं कर पाया। आपकी सेव की हुई शॉट योजना और क्लिप सुरक्षित हैं।',
    all_shots_skipped: 'सभी शॉट छोड़े गए हैं। शूटिंग शुरू करने के लिए एक शामिल करें।',
    scan_again: 'फिर से स्कैन करें', generate_script: 'स्कैन से मेरी स्क्रिप्ट बनाएँ', skip_scan: 'स्कैन के बिना जारी रखें',
    move_guide: 'मूवमेंट गाइड', live_director: 'लाइव निर्देशक',
    director_checking: 'आपके शॉट के लिए जगह देखी जा रही है…', director_refresh: 'नई दिशा पाएँ',
    flashlight: 'फ़्लैशलाइट', brightness: 'ब्राइटनेस', exposure: 'एक्सपोज़र', framing: 'फ्रेमिंग',
    move_dolly_out: 'पीछे हटें', move_tracking: 'सब्जेक्ट के साथ चलें', move_orbit: 'सब्जेक्ट के चारों ओर जाएँ',
    move_reveal: 'दिखाने के लिए धीरे सरकें', move_handheld: 'धीरे चलें', zoom: 'ज़ूम',
    zoom_unavailable: 'इस कैमरे का ज़ूम अभी नहीं बदला जा सकता।', brightness_up: 'ब्राइटनेस बढ़ाएँ', brightness_down: 'ब्राइटनेस घटाएँ',
    stability: 'स्थिरता', clip_saved: 'क्लिप सेव हुई', rating_pending: 'AI इस शॉट को रेट कर रहा है…', saving_clip: 'आपकी क्लिप सेव हो रही है…', keep: 'रखें', edit_this_clip: 'यह क्लिप एडिट करें', sharpness: 'शार्पनेस', shot_match: 'शॉट मिलान', great_shot: 'बहुत अच्छा शॉट!', retake_suggested: 'दोबारा लेना बेहतर होगा',
    retake_required: 'दोबारा शूट करें', retake: 'फिर से लें', 
    finish_edit: 'पूरा करें और एडिट करें', 
    delete_project: 'प्रोजेक्ट हटाएँ', delete_project_confirm: '“{title}” हटाएँ? इसकी क्लिप, संगीत और एक्सपोर्ट भी हट जाएँगे।',
    delete_project_action: 'हटाएँ', delete_project_failed: 'प्रोजेक्ट हटाया नहीं जा सका। फिर कोशिश करें।',
  },
  es: {
    welcome_back: 'Bienvenido', new_reel: 'Nuevo Reel', dashboard: 'Inicio',
    projects: 'Proyectos', templates: 'Plantillas', profile: 'Perfil',
    start_shooting: 'Empezar', prepare_scenes: 'Preparando todas las escenas…',
    reel_ready: '¡Tu reel está listo!',
    choose_language: 'Elige tu idioma', language_subtitle: 'Puedes cambiarlo en cualquier momento en Ajustes.',
    continue: 'Continuar', signin_subtitle: 'Inicia sesión para seguir dirigiendo.', email: 'Correo electrónico', password: 'Contraseña',
    forgot_password: '¿Olvidaste tu contraseña?', sign_in: 'Iniciar sesión', new_here: '¿Eres nuevo?', create_account: 'Crear una cuenta',
    create_account_title: 'Crear cuenta', signup_subtitle: 'Tu primer reel está a 60 segundos.', full_name: 'Nombre completo',
    have_account: '¿Ya tienes una cuenta?', send_reset_link: 'Enviar enlace de restablecimiento', reset_password: 'Restablecer contraseña',
    new_password: 'Nueva contraseña', update_password: 'Actualizar contraseña', 
    type_of_shoot: 'Tipo de grabación', mood: 'Estilo', duration: 'Duración', platform: 'Plataforma',
    purpose_label: '¿Para qué es el video?', purpose_hint: 'Describe qué debe mostrar el video y por qué lo estás creando.',
    target_audience: 'Público objetivo (opcional)', environment_scan: 'Escaneo del entorno con IA',
    custom_script: 'Tu guion personalizado', scene_scan_label: 'Escaneo del entorno con IA', storyboard: 'Guion gráfico',
    no_purpose: 'Sin propósito', generate_storyboard: 'Crear guion con IA',
    directing_your_shoot: 'Preparando tu grabación…', preview_final_reel: 'Vista previa del reel',
    edit_video_export: 'Editar y exportar',
    scan_fallback: 'El escaneo automático no estaba disponible; el guion usa tu descripción.',
    
    scan_explainer: 'Escanea el lugar donde grabarás. La IA usará la escena y tu descripción para crear un plan de tomas.',
    camera_access_needed: 'Se necesita acceso a la cámara', scan_permission: 'Permite el acceso para escanear el lugar de grabación.', starting_camera: 'Iniciando cámara…',
    grant_access: 'Permitir acceso', scan_start: 'Iniciar escaneo', scan_stop: 'Detener y analizar',
    scan_capture_hint: 'Gira lentamente por el espacio. El escaneo guarda 6–8 ángulos nítidos y distintos.', 
    scan_angles_progress: '{count} de {total} ángulos', scan_pan_hint: 'Gira lentamente hacia la derecha', scan_slow_down: 'Muy borroso. Ve un poco más despacio.',
    scan_keep_panning: 'Misma vista. Sigue girando.', scan_found: 'Lo que encontré', scan_best_spots: 'Mejores lugares para grabar', scan_watch_out: 'Ten cuidado con',
    scan_light: 'Luz', scan_backgrounds: 'Mejores fondos',
    analyzing_scene: 'Analizando la escena…',
    scene_analyzed: 'Escena analizada', 
    creator_skill_level: '¿Cuánta experiencia tienes filmando?', skill_help: 'Puedes cambiarlo cuando quieras. El nivel principiante es el predeterminado.',
    beginner: 'Principiante', creator: 'Creador', pro: 'Pro',
    phase_hook: 'Gancho', phase_detail: 'Detalle', phase_action: 'Acción', phase_hero: 'Protagonista', phase_cta: 'Final',
    shot_current: 'Actual', shot_done: 'Listo', shot_upcoming: 'Próximo', shot_retake: 'Repetir', shot_skipped: 'Omitido', shot_plan: 'Plan de tomas',
    skip_shot: 'Omitir toma', include_shot: 'Incluir toma',
    storyboard_preserved: 'La IA no pudo actualizar el plan. Tu guion y tus clips guardados siguen intactos.',
    all_shots_skipped: 'Todas las tomas están omitidas. Incluye una para empezar a grabar.',
    scan_again: 'Volver a escanear', generate_script: 'Usar el escaneo y crear mi guion', skip_scan: 'Continuar sin escanear',
    move_guide: 'Guía de movimiento',
    flashlight: 'Linterna', brightness: 'Brillo', exposure: 'Exposición', framing: 'Encuadre',
    move_dolly_out: 'Aléjate', move_tracking: 'Sigue al sujeto', move_orbit: 'Rodea al sujeto',
    move_reveal: 'Desliza para mostrar', move_handheld: 'Muévete suavemente', zoom: 'Zoom',
    zoom_unavailable: 'Esta cámara no puede cambiar el zoom ahora.', brightness_up: 'Aumentar brillo', brightness_down: 'Reducir brillo',
    stability: 'Estabilidad', clip_saved: 'Clip guardado', rating_pending: 'La IA está valorando esta toma…', saving_clip: 'Guardando el clip…', keep: 'Conservar', edit_this_clip: 'Editar este clip', sharpness: 'Nitidez', shot_match: 'Coincidencia', great_shot: '¡Gran toma!', retake_suggested: 'Se recomienda repetir',
    retake_required: 'Hay que repetir', retake: 'Repetir', 
    finish_edit: 'Finalizar y editar', 
    delete_project: 'Eliminar proyecto', delete_project_confirm: '¿Eliminar “{title}”? También se eliminarán sus clips, audio y videos exportados.',
    delete_project_action: 'Eliminar', delete_project_failed: 'No se pudo eliminar el proyecto. Inténtalo de nuevo.',
  },
};

const LANG_KEY = 'reeldirector.language';
const ONBOARD_KEY = 'reeldirector.onboarded';

let currentLang = 'en';
let dynamicStrings: Record<string, string> = {};
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const fallbackBackend = (Constants.expoConfig?.extra?.backendUrl || '').replace(/\/+$/, '');
const translationRequests = new Map<string, Promise<void>>();
const translationAttempts = new Set<string>();
const TRANSLATION_CACHE_VERSION = 9;
/** Whether the chosen language's labels are being fetched (first use can take a little while). */
export type TranslationStatus = 'ready' | 'loading' | 'failed';
let translationStatus: TranslationStatus = 'ready';
function setStatus(next: TranslationStatus) {
  if (translationStatus !== next) { translationStatus = next; notify(); }
}

function fetchTranslations(code: string) {
  const active = translationRequests.get(code);
  if (active) return active;
  const request = fetchTranslationsOnce(code).finally(() => translationRequests.delete(code));
  translationRequests.set(code, request);
  return request;
}

async function fetchTranslationsOnce(code: string) {
  if (code === 'en') { dynamicStrings = {}; setStatus('ready'); notify(); return; }
  const cacheKey = `reeldirector.translations.v${TRANSLATION_CACHE_VERSION}.${code}`;
  const cache = await AsyncStorage.getItem(cacheKey);
  if (cache) {
    try {
      const translated = JSON.parse(cache);
      if (translated && typeof translated === 'object' && Object.keys(translated).length) {
        if (currentLang === code) { dynamicStrings = translated; setStatus('ready'); notify(); }
        return;
      }
    } catch { /* Replace a stale or malformed translation cache. */ }
    await AsyncStorage.removeItem(cacheKey).catch(() => {});
  }
  if (!fallbackBackend || translationAttempts.has(code)) return;
  translationAttempts.add(code);
  setStatus('loading');
  let ok = false;
  try {
    const controller = new AbortController();
    // The first request for a language translates every label on the server.
    const timeout = setTimeout(() => controller.abort(), 120_000);
    const response = await fetch(`${fallbackBackend}/api/ui/translations/${encodeURIComponent(code)}`, { signal: controller.signal });
    clearTimeout(timeout);
    if (!response.ok) return;
    const body = await response.json();
    if (body?.translations && typeof body.translations === 'object') {
      const translated = body.translations as Record<string, string>;
      await AsyncStorage.setItem(cacheKey, JSON.stringify(translated));
      if (currentLang === code) { dynamicStrings = translated; notify(); }
      ok = true;
    }
  } catch { /* Cached or built-in text stays available offline. */ }
  if (currentLang === code) setStatus(ok ? 'ready' : 'failed');
}

export async function getLanguage(): Promise<string> {
  const v = await AsyncStorage.getItem(LANG_KEY);
  currentLang = v || 'en';
  if (currentLang !== 'en' && !Object.keys(dynamicStrings).length) void fetchTranslations(currentLang);
  return currentLang;
}
export async function setLanguage(code: string) {
  currentLang = code;
  dynamicStrings = STRINGS[code] || {};
  await AsyncStorage.setItem(LANG_KEY, code);
  notify();
  translationAttempts.delete(code);
  void fetchTranslations(code);
}
export async function isOnboarded(): Promise<boolean> {
  return (await AsyncStorage.getItem(ONBOARD_KEY)) === '1';
}
export async function markOnboarded() {
  await AsyncStorage.setItem(ONBOARD_KEY, '1');
}
/** The app language right now (set at start-up and by setLanguage). */
export function currentLanguage(): string {
  return currentLang;
}
export function t(key: string): string {
  return dynamicStrings[key] || STRINGS[currentLang]?.[key] || STRINGS.en[key] || key;
}
/** A display label for a stored value like `social_media`, using translations when available. */
export function labelFor(prefix: 'shoot_type' | 'style' | 'mood', value?: string | null): string {
  if (!value) return '';
  const key = `${prefix}_${value}`;
  const translated = t(key);
  if (translated !== key) return translated;
  const words = String(value).replace(/_/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The current translation status, re-rendering when it changes. */
export function useTranslationStatus(): TranslationStatus {
  const [status, setLocal] = useState<TranslationStatus>(translationStatus);
  useEffect(() => {
    const listener = () => setLocal(translationStatus);
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, []);
  return status;
}

export function useT() {
  const [, force] = useState(0);
  useEffect(() => {
    const listener = () => force((n) => n + 1);
    listeners.add(listener);
    getLanguage().then(listener);
    return () => { listeners.delete(listener); };
  }, []);
  return t;
}
