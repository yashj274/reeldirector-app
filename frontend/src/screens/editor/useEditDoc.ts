import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { api } from '@/src/api';
import { toEditProject } from '@/src/editor/project';
import { forStorage, migrateV1, reconcile, toLegacySettings } from '@/src/editor/editDoc';
import type { EditProject } from '@/src/editor/types';
import { theme } from '@/src/theme';

const HISTORY_LIMIT = 60;
const AUTOSAVE_DELAY = 900;

/** The editable document for a project, built from whatever the project last saved. */
export function docFromProject(project: any): EditProject {
  if (project?.edit_json?.version === 2) return reconcile(project.edit_json, project);
  const settings = project?.edit_settings || {};
  return reconcile(migrateV1(toEditProject(project, settings), settings), project);
}

export type SaveState = 'saved' | 'unsaved' | 'saving' | 'error';

/**
 * Loads the project, keeps the edit document with undo/redo history, and saves
 * it automatically shortly after each change.
 */
export function useEditDoc(id: string | undefined) {
  const [project, setProject] = useState<any>(null);
  const [doc, setDoc] = useState<EditProject | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [error, setError] = useState('');
  const [historySize, setHistorySize] = useState({ back: 0, forward: 0 });
  const back = useRef<EditProject[]>([]);
  const forward = useRef<EditProject[]>([]);
  const docRef = useRef<EditProject | null>(null);
  const projectRef = useRef<any>(null);
  const dirty = useRef(false);
  const savingRef = useRef<Promise<void> | null>(null);
  docRef.current = doc;
  projectRef.current = project;

  const syncHistory = () => setHistorySize({ back: back.current.length, forward: forward.current.length });

  useFocusEffect(useCallback(() => {
    if (!id) return undefined;
    let alive = true;
    api.getProject(id).then((loaded) => {
      if (!alive) return;
      setProject(loaded);
      // Coming back from the camera keeps unsaved edits and adds what changed.
      setDoc((current) => (current && dirty.current ? reconcile(current, loaded) : docFromProject(loaded)));
      setError('');
    }).catch((loadError: any) => { if (alive) setError(loadError?.message || 'Could not load this project.'); });
    return () => { alive = false; };
  }, [id]));

  /** Replace the document. `history: false` is for the moves of a drag after its first. */
  const commit = useCallback((next: EditProject, history = true) => {
    const current = docRef.current;
    if (!current || next === current) return;
    if (history) {
      back.current = [...back.current.slice(-(HISTORY_LIMIT - 1)), current];
      forward.current = [];
      syncHistory();
    }
    docRef.current = next;
    dirty.current = true;
    setDoc(next);
    setSaveState('unsaved');
  }, []);

  /** Record the state before a drag, so the whole drag undoes in one step. */
  const checkpoint = useCallback(() => {
    if (!docRef.current) return;
    back.current = [...back.current.slice(-(HISTORY_LIMIT - 1)), docRef.current];
    forward.current = [];
    syncHistory();
  }, []);

  const undo = useCallback(() => {
    const previous = back.current.pop();
    if (!previous || !docRef.current) return;
    forward.current.push(docRef.current);
    syncHistory();
    docRef.current = previous;
    dirty.current = true;
    setDoc(previous);
    setSaveState('unsaved');
  }, []);

  const redo = useCallback(() => {
    const next = forward.current.pop();
    if (!next || !docRef.current) return;
    back.current.push(docRef.current);
    syncHistory();
    docRef.current = next;
    dirty.current = true;
    setDoc(next);
    setSaveState('unsaved');
  }, []);

  const save = useCallback(async () => {
    if (!id || !docRef.current || !projectRef.current) return;
    if (savingRef.current) await savingRef.current;
    if (!dirty.current) return;
    const snapshot = docRef.current;
    const run = (async () => {
      setSaveState('saving');
      try {
        await api.saveEditDoc(id, forStorage(snapshot), toLegacySettings(snapshot, projectRef.current, theme.reelText));
        if (docRef.current === snapshot) {
          dirty.current = false;
          setSaveState('saved');
        } else {
          setSaveState('unsaved');
        }
        setError('');
      } catch (saveError: any) {
        setSaveState('error');
        setError(saveError?.message || 'Could not save your edits. They will be retried.');
      }
    })();
    savingRef.current = run;
    await run;
    savingRef.current = null;
  }, [id]);

  // Autosave a moment after the last change.
  useEffect(() => {
    if (saveState !== 'unsaved') return undefined;
    const timer = setTimeout(() => { void save(); }, AUTOSAVE_DELAY);
    return () => clearTimeout(timer);
  }, [doc, saveState, save]);

  // Retry a failed save after a pause.
  useEffect(() => {
    if (saveState !== 'error') return undefined;
    const timer = setTimeout(() => { void save(); }, 8000);
    return () => clearTimeout(timer);
  }, [saveState, save]);

  // Save on leaving the screen.
  useEffect(() => () => { if (dirty.current) void save(); }, [save]);

  /** Reload the project after media changed elsewhere (music, voiceover, expired links). */
  const refreshProject = useCallback(async () => {
    if (!id) return null;
    const loaded = await api.getProject(id);
    setProject(loaded);
    const current = docRef.current;
    if (current) {
      const next = reconcile(current, loaded);
      if (JSON.stringify(forStorage(next)) !== JSON.stringify(forStorage(current))) commit(next, false);
    }
    return loaded;
  }, [id, commit]);

  return {
    project, setProject, doc, commit, checkpoint, undo, redo,
    canUndo: historySize.back > 0, canRedo: historySize.forward > 0,
    save, saveState, error, setError, refreshProject,
  };
}
