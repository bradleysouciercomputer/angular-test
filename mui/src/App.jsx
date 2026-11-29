import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Box, Button, Container, CssBaseline, Dialog, DialogActions, DialogContent, DialogTitle,
  IconButton, List, ListItem, ListItemButton, ListItemIcon, ListItemText, Menu, MenuItem,
  Snackbar, Stack, TextField, ThemeProvider, Tooltip, Typography, createTheme
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import AudioFileOutlinedIcon from '@mui/icons-material/AudioFileOutlined';
import BackupOutlinedIcon from '@mui/icons-material/BackupOutlined';
import CloseIcon from '@mui/icons-material/Close';
import DarkModeOutlinedIcon from '@mui/icons-material/DarkModeOutlined';
import DeleteIcon from '@mui/icons-material/Delete';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import InsertDriveFileOutlinedIcon from '@mui/icons-material/InsertDriveFileOutlined';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import LightModeOutlinedIcon from '@mui/icons-material/LightModeOutlined';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import MovieOutlinedIcon from '@mui/icons-material/MovieOutlined';
import PaletteOutlinedIcon from '@mui/icons-material/PaletteOutlined';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import RestoreOutlinedIcon from '@mui/icons-material/RestoreOutlined';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';

const DB_NAME = 'localvault-browser-storage';
const THEME_KEY = 'localvault-theme';
const MAX_EDITABLE_TEXT_BYTES = 1_000_000;
const TEXT_PREVIEW_BYTES = 500_000;

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('This browser does not support local file storage.'));
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('folders')) db.createObjectStore('folders', { keyPath: 'id' });
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error ?? new Error('Could not open local storage.'));
    request.onblocked = () => reject(new Error('LocalVault storage is busy in another tab. Close other LocalVault tabs and try again.'));
  });
}

async function getStoredFiles() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readonly');
    const request = tx.objectStore('files').getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not read local files.'));
    tx.onabort = () => reject(tx.error ?? new Error('The read operation was interrupted.'));
  });
}

async function putStoredFile(file) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').put(file);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not save this file.'));
    tx.onabort = () => reject(tx.error ?? new Error('The save operation was interrupted.'));
  });
}

async function putStoredFiles(files) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    const store = tx.objectStore('files');
    files.forEach(file => store.put(file));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not restore files.'));
    tx.onabort = () => reject(tx.error ?? new Error('The restore operation was interrupted.'));
  });
}

async function removeStoredFile(id) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not delete this file.'));
    tx.onabort = () => reject(tx.error ?? new Error('The delete operation was interrupted.'));
  });
}

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const power = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, power)).toFixed(power === 0 ? 0 : 1)} ${units[power]}`;
}

const extensionOf = file => file.name.split('.').pop()?.toLowerCase() ?? '';
function isTextFile(file) {
  return file.type.startsWith('text/') || ['txt','md','csv','json','xml','log','yaml','yml','ini','html','css','js','ts'].includes(extensionOf(file));
}
function isImageFile(file) {
  return file.type.startsWith('image/') || ['png','jpg','jpeg','gif','webp','bmp','svg','avif'].includes(extensionOf(file));
}
function isPdfFile(file) { return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'); }
function isVideoFile(file) { return file.type.startsWith('video/') || ['mp4','webm','ogv','mov'].includes(extensionOf(file)); }
function isAudioFile(file) { return file.type.startsWith('audio/') || ['mp3','wav','ogg','m4a','aac','flac'].includes(extensionOf(file)); }

function FileTypeIcon({ file }) {
  if (isImageFile(file)) return <ImageOutlinedIcon />;
  if (isPdfFile(file)) return <PictureAsPdfOutlinedIcon />;
  if (isVideoFile(file)) return <MovieOutlinedIcon />;
  if (isAudioFile(file)) return <AudioFileOutlinedIcon />;
  if (isTextFile(file)) return <DescriptionOutlinedIcon />;
  return <InsertDriveFileOutlinedIcon />;
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return reject(new Error('Could not read a stored file for backup.'));
      resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read a stored file for backup.'));
    reader.readAsDataURL(blob);
  });
}

function decodeBackupFile(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('The backup contains an invalid file record.');
  const { id, name, type, size, lastModified, addedAt, folderId, favorite, trashed, data } = entry;
  if (
    typeof id !== 'string' || !id || typeof name !== 'string' || typeof type !== 'string' ||
    !Number.isSafeInteger(size) || size < 0 || !Number.isFinite(lastModified) || !Number.isFinite(addedAt) ||
    (folderId !== null && typeof folderId !== 'string') || typeof favorite !== 'boolean' ||
    typeof trashed !== 'boolean' || typeof data !== 'string'
  ) throw new Error('The backup contains invalid file information.');

  let binary;
  try { binary = atob(data); } catch { throw new Error(`The backup data for "${name}" is damaged.`); }
  if (binary.length !== size) throw new Error(`The backup data for "${name}" is incomplete.`);

  const parts = [];
  for (let offset = 0; offset < binary.length; offset += 0x8000) {
    const segment = binary.slice(offset, offset + 0x8000);
    const bytes = new Uint8Array(segment.length);
    for (let i = 0; i < segment.length; i += 1) bytes[i] = segment.charCodeAt(i);
    parts.push(bytes);
  }

  const safeType = type || 'application/octet-stream';
  return {
    id, name, type: safeType, size, lastModified, addedAt, folderId, favorite, trashed,
    blob: new Blob(parts, { type: safeType })
  };
}

export default function App() {
  const [mode, setMode] = useState(() => {
    try { return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'; }
    catch { return 'light'; }
  });
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [activePreview, setActivePreview] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewText, setPreviewText] = useState('');
  const [originalPreviewText, setOriginalPreviewText] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [savingText, setSavingText] = useState(false);
  const [pendingRestore, setPendingRestore] = useState(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState(null);
  const [notice, setNotice] = useState({ open: false, message: '', severity: 'success' });
  const filePickerRef = useRef(null);
  const backupPickerRef = useRef(null);

  const theme = useMemo(() => createTheme({ palette: { mode } }), [mode]);

  const notify = useCallback((message, severity = 'success') => setNotice({ open: true, message, severity }), []);
  const loadFiles = useCallback(async () => {
    try {
      const stored = await getStoredFiles();
      setFiles([...stored].sort((a, b) => b.addedAt - a.addedAt));
    } catch (error) {
      console.error('Could not load local files', error);
      notify('Could not open local storage.', 'error');
    } finally { setLoading(false); }
  }, [notify]);

  useEffect(() => { void loadFiles(); }, [loadFiles]);
  useEffect(() => {
    try { localStorage.setItem(THEME_KEY, mode); }
    catch (error) { console.warn('Could not save the theme preference', error); }
  }, [mode]);

  useEffect(() => {
    if (!activePreview) { setPreviewUrl(''); return undefined; }
    const url = URL.createObjectURL(activePreview.blob);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [activePreview]);

  useEffect(() => {
    if (!activePreview || !isTextFile(activePreview)) {
      setPreviewText('');
      setOriginalPreviewText('');
      setPreviewLoading(false);
      return undefined;
    }

    let cancelled = false;
    const editable = activePreview.size <= MAX_EDITABLE_TEXT_BYTES;
    setPreviewLoading(true);
    setPreviewText('Loading preview…');
    setOriginalPreviewText('');
    activePreview.blob.slice(0, editable ? activePreview.size : TEXT_PREVIEW_BYTES).text()
      .then(content => {
        if (cancelled) return;
        const display = editable ? content : content + '\n\n[This file is too large to edit here. Download it to make changes.]';
        setPreviewText(display);
        setOriginalPreviewText(display);
        setPreviewLoading(false);
      })
      .catch(error => {
        console.error('Could not read text preview', error);
        if (!cancelled) {
          setPreviewText('This file could not be previewed.');
          setOriginalPreviewText('This file could not be previewed.');
          setPreviewLoading(false);
        }
      });
    return () => { cancelled = true; };
  }, [activePreview]);

  const handleFileInput = async event => {
    const selected = event.target.files ? Array.from(event.target.files) : [];
    event.target.value = '';
    if (!selected.length) return;
    try {
      for (const source of selected) {
        await putStoredFile({
          id: crypto.randomUUID(), name: source.name, type: source.type || 'application/octet-stream',
          size: source.size, lastModified: source.lastModified, addedAt: Date.now(),
          folderId: null, favorite: false, trashed: false, blob: source
        });
      }
      await loadFiles();
      notify(selected.length === 1 ? 'File added' : `${selected.length} files added`);
    } catch (error) {
      console.error('Could not save selected files', error);
      await loadFiles();
      notify('Some files could not be saved. Check available browser storage.', 'error');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    try {
      await removeStoredFile(target.id);
      await loadFiles();
      notify('File deleted');
    } catch (error) {
      console.error('Could not delete local file', error);
      notify('Could not delete this file.', 'error');
    }
  };

  const downloadFile = file => {
    const url = URL.createObjectURL(file.blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const backupFiles = async () => {
    setMenuAnchor(null);
    try {
      const stored = await getStoredFiles();
      if (!stored.length) { notify('There are no files to back up yet.', 'info'); return; }
      const backup = {
        format: 'localvault-backup',
        version: 1,
        createdAt: new Date().toISOString(),
        files: await Promise.all(stored.map(async file => ({
          id: file.id, name: file.name, type: file.type, size: file.size,
          lastModified: file.lastModified, addedAt: file.addedAt,
          folderId: file.folderId, favorite: file.favorite, trashed: file.trashed,
          data: await blobToBase64(file.blob)
        })))
      };
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `localvault-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify('Backup downloaded');
    } catch (error) {
      console.error('Could not create LocalVault backup', error);
      notify('Could not create the backup. Check available memory and try again.', 'error');
    }
  };

  const handleBackupInput = async event => {
    const source = event.target.files?.[0] ?? null;
    event.target.value = '';
    if (!source) return;
    try {
      const parsed = JSON.parse(await source.text());
      if (!parsed || typeof parsed !== 'object' || parsed.format !== 'localvault-backup' ||
          parsed.version !== 1 || !Array.isArray(parsed.files)) {
        throw new Error('This file is not a valid LocalVault backup.');
      }
      const restored = parsed.files.map(decodeBackupFile);
      if (!restored.length) { notify('This backup does not contain any files.', 'info'); return; }
      setPendingRestore(restored);
      setRestoreOpen(true);
    } catch (error) {
      console.error('Could not read LocalVault backup', error);
      notify(error instanceof Error ? error.message : 'Could not read this backup.', 'error');
    }
  };

  const confirmRestore = async () => {
    if (!pendingRestore) return;
    const restored = pendingRestore;
    setRestoreOpen(false);
    setPendingRestore(null);
    try {
      await putStoredFiles(restored);
      await loadFiles();
      notify(restored.length === 1 ? '1 file restored' : `${restored.length} files restored`);
    } catch (error) {
      console.error('Could not restore LocalVault backup', error);
      notify('Could not restore the backup. Check available browser storage.', 'error');
    }
  };

  const saveTextFile = async () => {
    if (!activePreview || !isTextFile(activePreview) || activePreview.size > MAX_EDITABLE_TEXT_BYTES ||
        previewLoading || savingText || previewText === originalPreviewText) return;
    setSavingText(true);
    try {
      const content = previewText;
      const blob = new Blob([content], { type: activePreview.type || 'text/plain;charset=utf-8' });
      const updated = { ...activePreview, size: blob.size, lastModified: Date.now(), blob };
      await putStoredFile(updated);
      setActivePreview(updated);
      setOriginalPreviewText(content);
      await loadFiles();
      notify('File saved');
    } catch (error) {
      console.error('Could not save edited text file', error);
      notify('Could not save this file. Check available browser storage.', 'error');
    } finally { setSavingText(false); }
  };

  const closePreview = () => {
    setActivePreview(null);
    setPreviewText('');
    setOriginalPreviewText('');
    setPreviewLoading(false);
  };

  const canEditPreview = Boolean(activePreview && isTextFile(activePreview) && activePreview.size <= MAX_EDITABLE_TEXT_BYTES);
  const hasUnsavedChanges = previewText !== originalPreviewText;

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Container maxWidth="md">
        <Stack spacing={2} sx={{ py: 4 }}>
          <Stack
            component="header"
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            alignItems={{ xs: 'stretch', sm: 'center' }}
            justifyContent="space-between"
          >
            <Box>
              <Typography component="h1" variant="h5">Files</Typography>
              <Typography variant="body2" color="text.secondary">Stored locally on this device</Typography>
            </Box>

            <Stack direction="row" spacing={1} alignItems="center">
              <Tooltip title={mode === 'dark' ? 'Light mode' : 'Dark mode'}>
                <IconButton
                  aria-label={mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                  onClick={() => setMode(current => current === 'dark' ? 'light' : 'dark')}
                >
                  {mode === 'dark' ? <LightModeOutlinedIcon /> : <DarkModeOutlinedIcon />}
                </IconButton>
              </Tooltip>

              <Tooltip title="Options">
                <IconButton aria-label="Open options" onClick={event => setMenuAnchor(event.currentTarget)}>
                  <MoreVertIcon />
                </IconButton>
              </Tooltip>
              <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={() => setMenuAnchor(null)}>
                <MenuItem onClick={backupFiles}>
                  <ListItemIcon><BackupOutlinedIcon /></ListItemIcon>
                  <ListItemText primary="Back up files" />
                </MenuItem>
                <MenuItem onClick={() => { setMenuAnchor(null); backupPickerRef.current?.click(); }}>
                  <ListItemIcon><RestoreOutlinedIcon /></ListItemIcon>
                  <ListItemText primary="Restore backup" />
                </MenuItem>
                <MenuItem component="a" href="/angular-test/angular/" onClick={() => setMenuAnchor(null)}>
                  <ListItemIcon><PaletteOutlinedIcon /></ListItemIcon>
                  <ListItemText primary="Switch to Angular Material" />
                </MenuItem>
                <MenuItem component="a" href="/angular-test/" onClick={() => setMenuAnchor(null)}>
                  <ListItemIcon><TuneOutlinedIcon /></ListItemIcon>
                  <ListItemText primary="Choose style" />
                </MenuItem>
              </Menu>

              <Button variant="contained" startIcon={<AddIcon />} onClick={() => filePickerRef.current?.click()}>
                Add files
              </Button>
            </Stack>
          </Stack>

          <input ref={filePickerRef} type="file" multiple style={{ display: 'none' }} onChange={handleFileInput} />
          <input ref={backupPickerRef} type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={handleBackupInput} />

          {loading ? (
            <Typography color="text.secondary">Loading files…</Typography>
          ) : files.length === 0 ? (
            <Stack alignItems="center" spacing={1} sx={{ py: 8 }}>
              <InsertDriveFileOutlinedIcon />
              <Typography color="text.secondary">No files yet</Typography>
            </Stack>
          ) : (
            <List>
              {files.map(file => (
                <ListItem
                  key={file.id}
                  secondaryAction={
                    <Stack direction="row" spacing={1}>
                      <Tooltip title="Download">
                        <IconButton aria-label="Download file" onClick={() => downloadFile(file)}>
                          <DownloadOutlinedIcon />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Delete">
                        <IconButton aria-label="Delete file" onClick={() => setDeleteTarget(file)}>
                          <DeleteIcon />
                        </IconButton>
                      </Tooltip>
                    </Stack>
                  }
                >
                  <ListItemButton onClick={() => setActivePreview(file)}>
                    <ListItemIcon><FileTypeIcon file={file} /></ListItemIcon>
                    <ListItemText primary={file.name} secondary={formatBytes(file.size)} />
                  </ListItemButton>
                </ListItem>
              ))}
            </List>
          )}
        </Stack>
      </Container>

      <Dialog open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} fullWidth maxWidth="xs">
        <DialogTitle>Delete file?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Are you sure you want to delete <strong>{deleteTarget?.name}</strong>? This will permanently remove it from this browser.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteTarget(null)}>Cancel</Button>
          <Button color="error" variant="contained" onClick={confirmDelete}>Delete</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(activePreview)} onClose={closePreview} fullWidth maxWidth="lg">
        {activePreview && <>
          <DialogTitle>
            <Stack direction="row" alignItems="center" spacing={2}>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography component="div" variant="subtitle1">{activePreview.name}</Typography>
                <Typography variant="caption" color="text.secondary">{formatBytes(activePreview.size)}</Typography>
              </Box>
              <Tooltip title="Close">
                <IconButton aria-label="Close preview" onClick={closePreview}><CloseIcon /></IconButton>
              </Tooltip>
            </Stack>
          </DialogTitle>
          <DialogContent dividers>
            {isImageFile(activePreview) && previewUrl && (
              <Box component="img" src={previewUrl} alt={activePreview.name}
                sx={{ display: 'block', maxWidth: '100%', maxHeight: '70vh', objectFit: 'contain', mx: 'auto' }} />
            )}
            {isPdfFile(activePreview) && previewUrl && (
              <Box component="iframe" src={previewUrl} title={activePreview.name}
                sx={{ display: 'block', width: '100%', height: '70vh', border: 0 }} />
            )}
            {isVideoFile(activePreview) && previewUrl && (
              <Box component="video" src={previewUrl} controls
                sx={{ display: 'block', maxWidth: '100%', maxHeight: '70vh', mx: 'auto' }} />
            )}
            {isAudioFile(activePreview) && previewUrl && (
              <Stack alignItems="center" spacing={2} sx={{ py: 4 }}>
                <AudioFileOutlinedIcon />
                <audio src={previewUrl} controls style={{ maxWidth: '100%' }} />
              </Stack>
            )}
            {isTextFile(activePreview) && (canEditPreview ? (
              <TextField fullWidth multiline minRows={16} value={previewText}
                disabled={previewLoading || savingText} onChange={event => setPreviewText(event.target.value)}
                inputProps={{ spellCheck: false, 'aria-label': 'Text file contents' }} />
            ) : (
              <Box component="pre" sx={{ maxWidth: '100%', overflow: 'auto', whiteSpace: 'pre-wrap' }}>
                {previewText}
              </Box>
            ))}
            {!isImageFile(activePreview) && !isPdfFile(activePreview) && !isVideoFile(activePreview) &&
              !isAudioFile(activePreview) && !isTextFile(activePreview) && (
                <Stack alignItems="center" spacing={2} sx={{ py: 4 }}>
                  <InsertDriveFileOutlinedIcon />
                  <Typography color="text.secondary">Preview isn't available for this file type.</Typography>
                  <Button variant="contained" startIcon={<DownloadOutlinedIcon />}
                    onClick={() => { downloadFile(activePreview); closePreview(); }}>Download file</Button>
                </Stack>
              )}
          </DialogContent>
          {isTextFile(activePreview) && (
            <DialogActions>
              {canEditPreview ? <>
                <Typography variant="caption" color="text.secondary" sx={{ mr: 'auto' }}>
                  {previewLoading ? 'Loading…' : savingText ? 'Saving…' : hasUnsavedChanges ? 'Unsaved changes' : 'Changes saved'}
                </Typography>
                <Button onClick={closePreview} disabled={savingText}>Cancel</Button>
                <Button variant="contained" onClick={saveTextFile}
                  disabled={previewLoading || savingText || !hasUnsavedChanges}>Save</Button>
              </> : <>
                <Typography variant="caption" color="text.secondary" sx={{ mr: 'auto' }}>
                  This file is too large to edit here.
                </Typography>
                <Button onClick={() => downloadFile(activePreview)}>Download</Button>
                <Button variant="contained" onClick={closePreview}>Close</Button>
              </>}
            </DialogActions>
          )}
        </>}
      </Dialog>

      <Dialog open={restoreOpen} onClose={() => { setRestoreOpen(false); setPendingRestore(null); }} fullWidth maxWidth="xs">
        <DialogTitle>Restore backup?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            This will restore <strong>{pendingRestore?.length}</strong> files. Files with matching IDs will be replaced; other files already in LocalVault will be kept.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => { setRestoreOpen(false); setPendingRestore(null); }}>Cancel</Button>
          <Button variant="contained" onClick={confirmRestore}>Restore</Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={notice.open} autoHideDuration={3500}
        onClose={() => setNotice(current => ({ ...current, open: false }))}>
        <Alert severity={notice.severity}
          onClose={() => setNotice(current => ({ ...current, open: false }))}>{notice.message}</Alert>
      </Snackbar>
    </ThemeProvider>
  );
}
