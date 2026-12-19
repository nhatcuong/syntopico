import { useState, useEffect, useCallback, useRef, ElementRef } from 'react';
import {
  View,
  Animated,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Image,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getBookById, getSessionsByBookId, getBooksByLastSession, deleteBook, deleteSession, reassignSession, updateSessionNote, insertBook, BookRow, SessionRow } from '../db/database';
import { exportBook, ExportFormat } from '../services/bookBackup';
import { useRecording } from '../hooks/useRecording';
import { useVoiceCapture } from '../hooks/useVoiceCapture';
import { extractBookInfo, extractNoteOnly, amendNote } from '../services/extract';
import { fetchBookMetadata } from '../services/googleBooks';
import { findMatchingBook } from '../services/matchBook';
import { RootStackParamList } from '../navigation/types';
import NoteBlocksRenderer from '../components/NoteBlocksRenderer';
import { NAVY, ACCENT, MUTED, FAINT, DESTRUCTIVE, BODY, PAPER, SURFACE, HAIRLINE, CARD_SHADOW } from '../tokens';
import { useSetFabConfig } from '../contexts/FabController';

type Props = NativeStackScreenProps<RootStackParamList, 'Book'>;

// Header visibility never changes the scroll view or its content geometry.
const HERO_HEIGHT = 176;
const HEADER_REST_HEIGHT = 56;
const COMPACT_COVER_WIDTH = 58;
const COMPACT_COVER_HEIGHT = 84;
const COMPACT_HEADER_PADDING_TOP = 3;
const COMPACT_HEADER_PADDING_BOTTOM = 12;
const COMPACT_HEADER_HEIGHT =
  COMPACT_COVER_HEIGHT + COMPACT_HEADER_PADDING_TOP + COMPACT_HEADER_PADDING_BOTTOM;
// Finish the crossfade when the hero's bottom reaches the compact header's bottom.
const COLLAPSE_OFFSET = HEADER_REST_HEIGHT + HERO_HEIGHT - COMPACT_HEADER_HEIGHT;
const CROSSFADE_START = COLLAPSE_OFFSET - 48;
const HANDOFF_OFFSET = (CROSSFADE_START + COLLAPSE_OFFSET) / 2;

export default function BookScreen({ navigation, route }: Props) {
  const { bookId, highlightSessionId } = route.params;

  const [book, setBook] = useState<BookRow | null>(null);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [expandedId, setExpandedId] = useState<number | null>(highlightSessionId ?? null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [wrongBookSessionId, setWrongBookSessionId] = useState<number | null>(null);
  const [amendSessionId, setAmendSessionId] = useState<number | null>(null);
  const [reprocessingId, setReprocessingId] = useState<number | null>(null);
  const [isCollapsed, setIsCollapsed] = useState(false);

  const scrollViewRef = useRef<ElementRef<typeof ScrollView>>(null);
  const [viewportHeight, setViewportHeight] = useState(0);
  const scrollY = useRef(new Animated.Value(0)).current;
  const compactOpacity = scrollY.interpolate({
    inputRange: [CROSSFADE_START, COLLAPSE_OFFSET],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const heroOpacity = Animated.subtract(1, compactOpacity);
  // No easing or speed multiplier: the overlay follows the native scroll offset.
  const heroTranslateY = Animated.multiply(scrollY, -1);

  function handleScroll(event: { nativeEvent: { contentOffset: { y: number } } }) {
    // One comparison owns equality. Visibility never changes layout or offset,
    // so crossing this boundary cannot trigger another scroll in response.
    setIsCollapsed(event.nativeEvent.contentOffset.y >= HANDOFF_OFFSET);
  }

  function expandHeader() {
    scrollViewRef.current?.scrollTo({ y: 0, animated: true });
  }

  function load() {
    setBook(getBookById(bookId));
    setSessions(getSessionsByBookId(bookId));
  }

  useFocusEffect(useCallback(() => { load(); }, [bookId]));

  const { state, durationMs, start, stop, cleanup } = useRecording(({ sessionId }) => {
    load();
    setExpandedId(sessionId);
  }, bookId);

  useEffect(() => () => cleanup(), []);

  const amendCapture = useVoiceCapture((transcript) => {
    if (amendSessionId !== null) {
      const sid = amendSessionId;
      setAmendSessionId(null);
      handleAmend(sid, transcript);
    }
  });

  const wrongBookCapture = useVoiceCapture((transcript) => {
    if (wrongBookSessionId !== null) {
      const sid = wrongBookSessionId;
      setWrongBookSessionId(null);
      handleWrongBook(sid, transcript);
    }
  });

  const isRecording    = state === 'recording';
  const isProcessing   = state === 'transcribing' || state === 'extracting';
  const showOverlay    = isRecording || isProcessing;
  const amendIsActive  = amendCapture.state !== 'idle';
  const wrongBookIsActive = wrongBookCapture.state !== 'idle';

  // Registers this screen's FAB behavior with the single, app-wide FAB —
  // only takes effect while this screen is focused. Precedence (wrong-book
  // > amend > main note) matches which capture the main FAB should control
  // when more than one could technically be active — the "Wrong book?" and
  // "Amend" links (below) start their own capture directly; the FAB is only
  // ever the *stop* control for whichever of those is in flight, or the
  // start/stop control for a plain new note otherwise.
  const setFabConfig = useSetFabConfig();
  useFocusEffect(useCallback(() => {
    setFabConfig({
      fabState:
        wrongBookCapture.state === 'recording'    ? 'recording'  :
        wrongBookCapture.state === 'transcribing' ? 'processing' :
        amendCapture.state === 'recording'        ? 'recording'  :
        amendCapture.state === 'transcribing'     ? 'processing' :
        isRecording ? 'recording' : isProcessing  ? 'processing' : 'idle',
      onPress:
        wrongBookCapture.state === 'recording' ? wrongBookCapture.stop :
        amendCapture.state === 'recording'     ? amendCapture.stop     :
        isRecording ? stop : start,
      overlay:
        wrongBookIsActive ? { state: wrongBookCapture.state as 'recording' | 'transcribing', durationMs: wrongBookCapture.durationMs, customLabel: 'What book was that?' } :
        amendIsActive     ? { state: amendCapture.state as 'recording' | 'transcribing', durationMs: amendCapture.durationMs, customLabel: 'Amend a reading note' } :
        showOverlay       ? { state: state as 'recording' | 'transcribing' | 'extracting', durationMs, customLabel: 'Record your new reading note' } :
        null,
    });
  }, [
    isRecording, isProcessing, showOverlay, state, durationMs, start, stop,
    amendCapture.state, amendCapture.durationMs, amendCapture.stop,
    wrongBookCapture.state, wrongBookCapture.durationMs, wrongBookCapture.stop,
    amendIsActive, wrongBookIsActive,
  ]));

  function handleExport() {
    setMenuOpen(false);
    Alert.alert('Export notes', 'Choose a format', [
      { text: 'Markdown — Read and share your notes', onPress: () => void shareExport('markdown'), isPreferred: true },
      { text: 'JSON — Back up your data', onPress: () => void shareExport('json') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  async function shareExport(format: ExportFormat) {
    try {
      await exportBook(bookId, format);
    } catch (err: any) {
      Alert.alert('Export failed', err.message ?? 'Could not export book.');
    }
  }

  function handleDelete() {
    setMenuOpen(false);
    Alert.alert(
      'Delete book',
      `Delete "${book?.title}" and all its notes? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => { deleteBook(bookId); navigation.goBack(); },
        },
      ]
    );
  }

  async function handleWrongBook(sessionId: number, transcript: string) {
    try {
      const extracted = await extractBookInfo(transcript);
      if (!extracted.title) {
        Alert.alert("Couldn't identify", "We couldn't identify the book. Try again.");
        return;
      }
      const existing = getBooksByLastSession();
      const match = findMatchingBook(extracted.title, existing, extracted.author);
      let newBookId: number;
      if (match) {
        newBookId = match.id;
      } else {
        const metadata = await fetchBookMetadata(extracted.title, extracted.author);
        newBookId = insertBook(metadata, extracted);
      }
      reassignSession(sessionId, newBookId);
      if (newBookId === bookId) {
        load();
      } else {
        navigation.replace('Book', { bookId: newBookId, highlightSessionId: sessionId });
      }
    } catch (err: any) {
      Alert.alert('Error', err.message ?? 'Could not move note.');
    }
  }

  async function handleAmend(sessionId: number, transcript: string) {
    const session = sessions.find(s => s.id === sessionId);
    if (!session?.note) return;
    try {
      const updatedBlocks = await amendNote(session.note, transcript, book?.title ?? '', book?.author ?? null);
      updateSessionNote(sessionId, updatedBlocks);
      load();
    } catch (err: any) {
      Alert.alert('Error', err.message ?? 'Could not amend note.');
    }
  }

  async function handleReprocess(sessionId: number) {
    const session = sessions.find(s => s.id === sessionId);
    if (!session?.rawTranscript) return;
    setReprocessingId(sessionId);
    try {
      const { blocks } = await extractNoteOnly(session.rawTranscript, book?.title ?? '', book?.author ?? null);
      updateSessionNote(sessionId, blocks);
      load();
    } catch (err: any) {
      Alert.alert('Still failed', err.message ?? 'Could not process this note. Try again later.');
    } finally {
      setReprocessingId(null);
    }
  }

  function handleDeleteSession(sessionId: number) {
    Alert.alert(
      'Delete note',
      'Delete this note? This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => { deleteSession(sessionId); load(); } },
      ]
    );
  }

  function formatDate(dateStr: string) {
    return new Date(dateStr).toLocaleDateString('en-US', {
      weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
    });
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
    <View style={styles.content}>
      {/* Absolute header: its visibility never changes scroll geometry. */}
      <View style={styles.headerRow}>
        <View style={styles.headerButtonsRow}>
          <Animated.View style={{ opacity: heroOpacity }} pointerEvents={isCollapsed ? 'none' : 'auto'}
            accessibilityElementsHidden={isCollapsed} importantForAccessibility={isCollapsed ? 'no-hide-descendants' : 'auto'}>
            <TouchableOpacity onPress={() => navigation.goBack()} style={styles.navButton} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={styles.backChevron}>‹</Text>
            </TouchableOpacity>
          </Animated.View>
          <TouchableOpacity onPress={() => setMenuOpen(true)} style={styles.navButton} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Text style={styles.menuDots}>⋯</Text>
          </TouchableOpacity>
        </View>

        {/* Compact title — invisible (opacity 0, pointerEvents none) until
            scrolled past the collapse point, so it never affects the
            expanded/at-rest look even though its box is always present. */}
        <View style={styles.compactTitleTouchable} pointerEvents={isCollapsed ? 'auto' : 'none'}
          accessibilityElementsHidden={!isCollapsed} importantForAccessibility={isCollapsed ? 'auto' : 'no-hide-descendants'}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Expand book header" onPress={expandHeader} activeOpacity={0.7} style={styles.compactTitleTouchableInner}>
            <Animated.View style={[styles.compactTitle, { opacity: compactOpacity }]}>
              {book?.coverUrl ? (
                <Image source={{ uri: book.coverUrl }} style={styles.compactCover} resizeMode="cover" />
              ) : (
                <View style={styles.compactCoverPlaceholder} />
              )}
              <View style={styles.compactTextBlock}>
                <Text style={styles.compactTitleText} numberOfLines={1}>{book?.title}</Text>
                {book?.author && <Text style={styles.compactAuthorText} numberOfLines={1}>{book.author}</Text>}
              </View>
            </Animated.View>
          </TouchableOpacity>
        </View>

        {/* The compact header separates the notes from the fixed title. */}
        <Animated.View style={[styles.headerBottomDivider, { opacity: compactOpacity }]} pointerEvents="none" />
      </View>

      <Animated.ScrollView
        ref={scrollViewRef}
        style={styles.scrollView}
        contentContainerStyle={[styles.scroll, { minHeight: viewportHeight + COLLAPSE_OFFSET }]}
        onLayout={event => setViewportHeight(event.nativeEvent.layout.height)}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          { useNativeDriver: true, listener: handleScroll }
        )}
        contentInsetAdjustmentBehavior="never"
        scrollEventThrottle={16}
      >
        {/* Constant space inside the scroll view; never shrinks at handoff. */}
        <View style={styles.heroSpacer} />
        <View style={styles.divider} />

        {/* Sessions */}
        {sessions.length === 0 ? (
          <Text style={styles.noSessions}>No notes yet</Text>
        ) : (
          sessions.map(session => {
            const isExpanded  = expandedId === session.id;
            const isHighlighted = session.id === highlightSessionId;
            return (
              <TouchableOpacity
                key={session.id}
                style={[styles.sessionItem, isHighlighted && styles.sessionHighlighted]}
                onPress={() => setExpandedId(isExpanded ? null : session.id)}
                activeOpacity={0.75}
              >
                <View style={styles.sessionHeader}>
                  <Text style={styles.sessionDate}>{formatDate(session.sessionDate)}</Text>
                  {session.chapter && <Text style={styles.sessionChapter}>{session.chapter}</Text>}
                </View>
                {session.note === null ? (
                  isExpanded ? (
                    <View style={styles.fallbackContainer}>
                      <Text style={styles.fallbackBanner}>Processing failed — showing raw transcript</Text>
                      <Text style={styles.fallbackText}>{session.rawTranscript}</Text>
                    </View>
                  ) : (
                    <Text style={styles.fallbackBanner} numberOfLines={2}>
                      Processing failed — showing raw transcript
                    </Text>
                  )
                ) : (
                  <NoteBlocksRenderer blocks={session.note} collapsed={!isExpanded} />
                )}
                {isExpanded && (
                  <View style={styles.sessionActions}>
                    <TouchableOpacity
                      onPress={(e) => { e.stopPropagation(); setWrongBookSessionId(session.id); wrongBookCapture.start(); }}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <View style={styles.recordTrigger}>
                        <Text style={styles.sessionAction}>Wrong book?</Text>
                        <View style={styles.recordDot} />
                      </View>
                    </TouchableOpacity>
                    <View style={styles.sessionActionsRight}>
                      {session.note === null ? (
                        <TouchableOpacity
                          onPress={(e) => { e.stopPropagation(); handleReprocess(session.id); }}
                          disabled={reprocessingId === session.id}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                          <Text style={styles.sessionAction}>
                            {reprocessingId === session.id ? 'Re-processing…' : 'Re-process'}
                          </Text>
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          onPress={(e) => { e.stopPropagation(); setAmendSessionId(session.id); amendCapture.start(); }}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                          <View style={styles.recordTrigger}>
                            <Text style={styles.sessionAction}>Amend</Text>
                            <View style={styles.recordDot} />
                          </View>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        onPress={(e) => { e.stopPropagation(); handleDeleteSession(session.id); }}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Text style={[styles.sessionAction, styles.sessionActionDestructive]}>Delete</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
              </TouchableOpacity>
            );
          })
        )}

        {/* Clears the FAB, which (like this screen's `content`, now that
            SafeAreaView no longer reserves the bottom edge here) is
            positioned relative to the true screen bottom, not the safe-area
            inset — see GlobalRecordingUI. */}
        <View style={{ height: 130 }} />
      </Animated.ScrollView>

      {/* Above the opaque header, clipped only at the safe-area boundary.
          This visual copy follows exactly the same offset as the notes. */}
      <Animated.View style={[styles.heroOverlay, {
        opacity: heroOpacity,
        transform: [{ translateY: heroTranslateY }],
      }]} pointerEvents="none"
        accessibilityElementsHidden={isCollapsed} importantForAccessibility={isCollapsed ? 'no-hide-descendants' : 'auto'}>
        {book && (
          <View style={styles.bookHeader}>
            {book.coverUrl ? (
              <Image source={{ uri: book.coverUrl }} style={styles.cover} resizeMode="cover" />
            ) : (
              <View style={styles.coverPlaceholder} />
            )}
            <View style={styles.bookMeta}>
              <Text style={styles.bookTitle}>{book.title}</Text>
              {book.author && <Text style={styles.bookAuthor}>by {book.author}</Text>}
              {book.pageCount != null && <Text style={styles.bookDetail}>{book.pageCount} pages</Text>}
              {book.isbn && <Text style={styles.bookDetail}>ISBN {book.isbn}</Text>}
            </View>
          </View>
        )}
      </Animated.View>
      {/* Menu */}
      {menuOpen && (
        <View style={[StyleSheet.absoluteFillObject, { zIndex: 999 }]}>
          <TouchableOpacity style={StyleSheet.absoluteFillObject} activeOpacity={1} onPress={() => setMenuOpen(false)} />
          <View style={styles.menuCard}>
            <TouchableOpacity style={styles.menuItem} onPress={handleExport}>
              <Text style={styles.menuItemText}>Export notes</Text>
            </TouchableOpacity>
            <View style={styles.menuDivider} />
            <TouchableOpacity style={styles.menuItem} onPress={handleDelete}>
              <Text style={styles.menuItemDestructive}>Delete book</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: PAPER,
  },
  content: {
    flex: 1,
    overflow: 'hidden',
  },
  headerRow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: COMPACT_HEADER_HEIGHT,
    paddingHorizontal: 16,
    zIndex: 10,
    backgroundColor: PAPER,
    overflow: 'hidden',
  },
  headerButtonsRow: {
    height: HEADER_REST_HEIGHT,
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  // Edge-to-edge, unlike the in-content `divider` (which is inset by the
  // scroll content's own horizontal padding) — this one spans headerRow's
  // full width since it's meant to read as the row's own bottom border.
  headerBottomDivider: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 1,
    backgroundColor: HAIRLINE,
  },
  navButton: {
    padding: 4,
  },
  backChevron: {
    fontSize: 32,
    color: NAVY,
    lineHeight: 34,
  },
  menuDots: {
    fontSize: 22,
    color: NAVY,
    letterSpacing: 1,
  },
  // Anchored inside the fixed header so it shares no layout space with
  // the chevron. Its full compact height is reserved even while hidden.
  compactTitleTouchable: {
    position: 'absolute',
    left: 20,
    right: 44,
    top: 0,
    height: COMPACT_HEADER_HEIGHT,
  },
  compactTitleTouchableInner: {
    flex: 1,
  },
  compactTitle: {
    flex: 1,
    // paddingTop/paddingBottom reserve exactly COMPACT_COVER_HEIGHT of
    // content area (by construction, since COMPACT_HEADER_HEIGHT is derived
    // from these same three values) — alignItems then centers the cover
    // and text within that content area relative to each other, while the
    // asymmetric padding controls their position within the row as a whole.
    paddingTop: COMPACT_HEADER_PADDING_TOP,
    paddingBottom: COMPACT_HEADER_PADDING_BOTTOM,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  compactCover: {
    width: COMPACT_COVER_WIDTH,
    height: COMPACT_COVER_HEIGHT,
    borderRadius: 4,
    backgroundColor: '#C8BFAF',
  },
  compactCoverPlaceholder: {
    width: COMPACT_COVER_WIDTH,
    height: COMPACT_COVER_HEIGHT,
    borderRadius: 4,
    backgroundColor: '#C8BFAF',
  },
  compactTextBlock: {
    flexShrink: 1,
  },
  compactTitleText: {
    fontFamily: 'Newsreader_600SemiBold',
    fontSize: 17,
    color: NAVY,
    lineHeight: 20,
  },
  compactAuthorText: {
    fontSize: 13,
    color: MUTED,
    lineHeight: 16,
  },
  menuCard: {
    position: 'absolute',
    top: 56,
    right: 16,
    zIndex: 100,
    backgroundColor: SURFACE,
    borderRadius: 14,
    paddingVertical: 4,
    minWidth: 160,
    shadowColor: NAVY,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 14,
    elevation: 8,
  },
  menuItem: {
    paddingVertical: 13,
    paddingHorizontal: 16,
  },
  menuItemText: {
    fontSize: 15,
    color: NAVY,
  },
  menuItemDestructive: {
    fontSize: 15,
    color: DESTRUCTIVE,
  },
  menuDivider: {
    height: 1,
    backgroundColor: HAIRLINE,
  },
  scrollView: {
    flex: 1,
  },
  scroll: {
    paddingHorizontal: 20,
    paddingTop: HEADER_REST_HEIGHT,
  },
  heroSpacer: {
    height: HERO_HEIGHT,
  },
  heroOverlay: {
    position: 'absolute',
    top: HEADER_REST_HEIGHT,
    left: 20,
    right: 20,
    height: HERO_HEIGHT,
    zIndex: 20,
  },
  bookHeader: {
    flexDirection: 'row',
    gap: 16,
    marginTop: 8,
    marginBottom: 16,
  },
  cover: {
    width: 104,
    height: 152,
    borderRadius: 4,
    backgroundColor: '#C8BFAF',
  },
  coverPlaceholder: {
    width: 104,
    height: 152,
    borderRadius: 4,
    backgroundColor: '#C8BFAF',
  },
  bookMeta: {
    flex: 1,
    gap: 5,
    justifyContent: 'center',
  },
  bookTitle: {
    fontFamily: 'Newsreader_600SemiBold',
    fontSize: 24,
    color: NAVY,
    lineHeight: 28,
    letterSpacing: -0.4,
  },
  bookAuthor: {
    fontSize: 14,
    color: MUTED,
  },
  bookDetail: {
    fontSize: 12.5,
    color: FAINT,
  },
  divider: {
    height: 1,
    backgroundColor: HAIRLINE,
    // This same divider sits below the expanded hero AND below the
    // collapsed compact header — it needs real breathing room for the
    // former, which also adds a bit on top of the latter's already-tuned
    // COMPACT_HEADER_PADDING_BOTTOM. That's an acceptable trade: the
    // compact state has more room to spare than the expanded one has to
    // lose it from.
    marginBottom: 8,
  },
  noSessions: {
    fontSize: 15,
    color: MUTED,
    textAlign: 'center',
    marginTop: 32,
  },
  sessionItem: {
    backgroundColor: SURFACE,
    borderRadius: 14,
    padding: 14,
    marginBottom: 11,
    ...CARD_SHADOW,
    gap: 7,
  },
  sessionHighlighted: {
    borderWidth: 1,
    borderColor: ACCENT + 'AA',
    shadowColor: ACCENT,
    shadowOpacity: 0.12,
    shadowRadius: 16,
  },
  sessionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  sessionDate: {
    fontSize: 11,
    fontWeight: '700',
    color: MUTED,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  sessionChapter: {
    fontFamily: 'Newsreader_400Regular_Italic',
    fontSize: 13.5,
    color: ACCENT,
    lineHeight: 18,
  },
  fallbackContainer: {
    gap: 8,
  },
  fallbackBanner: {
    fontSize: 12.5,
    fontWeight: '700',
    color: DESTRUCTIVE,
  },
  fallbackText: {
    fontSize: 15.5,
    color: BODY,
    lineHeight: 25,
  },
  sessionActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  sessionActionsRight: {
    flexDirection: 'row',
    gap: 16,
  },
  sessionAction: {
    fontSize: 13,
    color: MUTED,
  },
  sessionActionDestructive: {
    color: DESTRUCTIVE,
  },
  recordTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  recordDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: ACCENT,
    opacity: 0.7,
  },
});
