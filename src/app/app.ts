import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  TemplateRef,
  ViewChild,
  inject,
  signal
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { LocalFileStore, VaultFile } from './local-file-store.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CommonModule,
    MatButtonModule,
    MatIconModule,
    MatDialogModule,
    MatSnackBarModule,
    MatTooltipModule,
    MatMenuModule,
    MatFormFieldModule,
    MatInputModule
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AppComponent implements OnInit, OnDestroy {
  private readonly store = inject(LocalFileStore);
  private readonly snackBar = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);
  private readonly sanitizer = inject(DomSanitizer);

  @ViewChild('deleteDialog') deleteDialog!: TemplateRef<unknown>;
  @ViewChild('previewDialog') previewDialog!: TemplateRef<unknown>;
  @ViewChild('restoreDialog') restoreDialog!: TemplateRef<unknown>;
  @ViewChild('createTextDialog') createTextDialog!: TemplateRef<unknown>;
  @ViewChild('renameDialog') renameDialog!: TemplateRef<unknown>;

  readonly deletingFile = signal<VaultFile | null>(null);
  readonly pendingRestore = signal<VaultFile[] | null>(null);
  readonly files = signal<VaultFile[]>([]);
  readonly loading = signal(true);
  readonly darkMode = signal(false);
  readonly activePreview = signal<VaultFile | null>(null);
  readonly previewText = signal('');
  readonly originalPreviewText = signal('');
  readonly previewLoading = signal(false);
  readonly savingText = signal(false);
  readonly newTextName = signal('Untitled.txt');
  readonly newTextContent = signal('');
  readonly creatingTextFile = signal(false);
  readonly renamingFile = signal<VaultFile | null>(null);
  readonly renameFileName = signal('');
  readonly savingRename = signal(false);
  readonly maxEditableTextBytes = 1_000_000;

  previewUrl = '';
  previewSafeUrl: SafeResourceUrl | string = '';

  ngOnDestroy(): void {
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
  }

  ngOnInit(): void {
    let savedTheme = 'light';
    try {
      savedTheme = localStorage.getItem('localvault-theme') ?? 'light';
    } catch (error) {
      console.warn('Could not read the saved theme preference', error);
    }
    this.applyTheme(savedTheme === 'dark', false);
    void this.loadFiles();
  }

  toggleTheme(): void {
    this.applyTheme(!this.darkMode(), true);
  }

  private applyTheme(isDark: boolean, savePreference: boolean): void {
    this.darkMode.set(isDark);
    document.body.classList.toggle('dark-mode', isDark);

    if (savePreference) {
      try {
        localStorage.setItem('localvault-theme', isDark ? 'dark' : 'light');
      } catch (error) {
        console.warn('Could not save the theme preference', error);
      }
    }
  }

  private async loadFiles(): Promise<void> {
    try {
      const files = await this.store.getFiles();
      this.files.set([...files].sort((a, b) => b.addedAt - a.addedAt));
    } catch (error) {
      console.error('Could not load local files', error);
      this.snackBar.open('Could not open local storage.', 'Dismiss', { duration: 4000 });
    } finally {
      this.loading.set(false);
    }
  }

  triggerFilePicker(picker: HTMLInputElement): void {
    picker.click();
  }

  async handleFileInput(event: Event): Promise<void> {
    const picker = event.target as HTMLInputElement;
    const selectedFiles = picker.files ? Array.from(picker.files) : [];
    picker.value = '';

    if (selectedFiles.length === 0) return;

    let added = 0;
    try {
      for (const source of selectedFiles) {
        const file: VaultFile = {
          id: crypto.randomUUID(),
          name: source.name,
          type: source.type || 'application/octet-stream',
          size: source.size,
          lastModified: source.lastModified,
          addedAt: Date.now(),
          folderId: null,
          favorite: false,
          trashed: false,
          blob: source
        };
        await this.store.saveFile(file);
        added += 1;
      }

      await this.loadFiles();
      this.snackBar.open(
        added === 1 ? 'File added' : `${added} files added`,
        'Dismiss',
        { duration: 2200 }
      );
    } catch (error) {
      console.error('Could not save selected files', error);
      await this.loadFiles();
      this.snackBar.open('Some files could not be saved. Check available browser storage.', 'Dismiss', { duration: 4500 });
    }
  }

  openCreateTextFile(): void {
    this.newTextName.set('Untitled.txt');
    this.newTextContent.set('');
    const dialogRef = this.dialog.open(this.createTextDialog, {
      width: '560px',
      maxWidth: 'calc(100vw - 32px)',
      autoFocus: 'first-tabbable'
    });

    dialogRef.afterClosed().subscribe((confirmed: unknown) => {
      if (confirmed === true) void this.saveCreatedTextFile();
    });
  }

  async saveCreatedTextFile(): Promise<void> {
    if (this.creatingTextFile()) return;

    let name = this.newTextName().trim();
    if (!name) {
      this.snackBar.open('Enter a file name.', 'Dismiss', { duration: 2500 });
      return;
    }

    if (name.includes('/') || name.includes('\\\\') || name.includes('\\0')) {
      this.snackBar.open('File names cannot contain slashes.', 'Dismiss', { duration: 3000 });
      return;
    }

    if (!name.includes('.')) name += '.txt';

    this.creatingTextFile.set(true);
    try {
      const content = this.newTextContent();
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const now = Date.now();
      const file: VaultFile = {
        id: crypto.randomUUID(),
        name,
        type: 'text/plain',
        size: blob.size,
        lastModified: now,
        addedAt: now,
        folderId: null,
        favorite: false,
        trashed: false,
        blob
      };

      await this.store.saveFile(file);
      await this.loadFiles();
      this.snackBar.open('Text file created', 'Dismiss', { duration: 2200 });
      this.openPreview(file);
    } catch (error) {
      console.error('Could not create text file', error);
      this.snackBar.open('Could not create this file. Check available browser storage.', 'Dismiss', { duration: 4000 });
    } finally {
      this.creatingTextFile.set(false);
    }
  }

  updateNewTextName(value: string): void {
    this.newTextName.set(value);
  }

  updateNewTextContent(value: string): void {
    this.newTextContent.set(value);
  }


  renameFile(file: VaultFile): void {
    this.renamingFile.set(file);
    this.renameFileName.set(file.name);
    const dialogRef = this.dialog.open(this.renameDialog, {
      width: '420px',
      maxWidth: 'calc(100vw - 32px)',
      autoFocus: 'first-tabbable'
    });

    dialogRef.afterClosed().subscribe(async (confirmed: unknown) => {
      const target = this.renamingFile();
      const newName = this.renameFileName().trim();
      this.renamingFile.set(null);
      if (confirmed === true && target) {
        await this.saveRenamedFile(target, newName);
      }
    });
  }

  updateRenameFileName(value: string): void {
    this.renameFileName.set(value);
  }

  isValidRenameFileName(): boolean {
    const name = this.renameFileName().trim();
    return name.length > 0 &&
      name.length <= 180 &&
      !name.includes('/') &&
      !name.includes('\\') &&
      !name.includes('\0');
  }

  private async saveRenamedFile(file: VaultFile, name: string): Promise<void> {
    if (!name) {
      this.snackBar.open('Enter a file name.', 'Dismiss', { duration: 2500 });
      return;
    }

    if (!this.isValidRenameFileName()) {
      this.snackBar.open('That file name is not valid.', 'Dismiss', { duration: 3000 });
      return;
    }

    if (name === file.name) return;

    this.savingRename.set(true);
    try {
      await this.store.saveFile({ ...file, name });
      await this.loadFiles();
      this.snackBar.open('File renamed', 'Dismiss', { duration: 2200 });
    } catch (error) {
      console.error('Could not rename local file', error);
      this.snackBar.open('Could not rename this file.', 'Dismiss', { duration: 3500 });
    } finally {
      this.savingRename.set(false);
    }
  }

  removeFile(file: VaultFile): void {
    this.deletingFile.set(file);
    const dialogRef = this.dialog.open(this.deleteDialog, {
      width: '400px',
      maxWidth: 'calc(100vw - 32px)',
      autoFocus: 'dialog'
    });

    dialogRef.afterClosed().subscribe((confirmed: unknown) => {
      this.deletingFile.set(null);
      if (confirmed !== true) return;
      void this.deleteConfirmedFile(file);
    });
  }

  private async deleteConfirmedFile(file: VaultFile): Promise<void> {
    try {
      await this.store.deleteFile(file.id);
      await this.loadFiles();
      this.snackBar.open('File deleted', 'Dismiss', { duration: 2000 });
    } catch (error) {
      console.error('Could not delete local file', error);
      this.snackBar.open('Could not delete this file.', 'Dismiss', { duration: 3500 });
    }
  }

  async backupFiles(): Promise<void> {
    try {
      const storedFiles = await this.store.getFiles();
      if (storedFiles.length === 0) {
        this.snackBar.open('There are no files to back up yet.', 'Dismiss', { duration: 2500 });
        return;
      }

      const backup = {
        format: 'localvault-backup',
        version: 1,
        createdAt: new Date().toISOString(),
        files: await Promise.all(storedFiles.map(async file => ({
          id: file.id,
          name: file.name,
          type: file.type,
          size: file.size,
          lastModified: file.lastModified,
          addedAt: file.addedAt,
          folderId: file.folderId,
          favorite: file.favorite,
          trashed: file.trashed,
          data: await this.blobToBase64(file.blob)
        })))
      };

      const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `localvault-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);

      this.snackBar.open('Backup downloaded', 'Dismiss', { duration: 2500 });
    } catch (error) {
      console.error('Could not create LocalVault backup', error);
      this.snackBar.open('Could not create the backup. Check available memory and try again.', 'Dismiss', { duration: 4500 });
    }
  }

  triggerBackupPicker(picker: HTMLInputElement): void {
    picker.click();
  }

  async handleBackupInput(event: Event): Promise<void> {
    const picker = event.target as HTMLInputElement;
    const source = picker.files?.[0] ?? null;
    picker.value = '';
    if (!source) return;

    try {
      const parsed: unknown = JSON.parse(await source.text());
      if (!this.isBackupPayload(parsed)) {
        throw new Error('This file is not a valid LocalVault backup.');
      }

      const restoredFiles = parsed.files.map(entry => this.decodeBackupFile(entry));
      if (restoredFiles.length === 0) {
        this.snackBar.open('This backup does not contain any files.', 'Dismiss', { duration: 3000 });
        return;
      }

      this.pendingRestore.set(restoredFiles);
      const dialogRef = this.dialog.open(this.restoreDialog, {
        width: '420px',
        maxWidth: 'calc(100vw - 32px)',
        autoFocus: 'dialog'
      });

      dialogRef.afterClosed().subscribe(async (confirmed: unknown) => {
        const files = this.pendingRestore();
        this.pendingRestore.set(null);
        if (confirmed === true && files) {
          await this.saveRestoredFiles(files);
        }
      });
    } catch (error) {
      console.error('Could not read LocalVault backup', error);
      const message = error instanceof Error ? error.message : 'Could not read this backup.';
      this.snackBar.open(message, 'Dismiss', { duration: 4500 });
    }
  }

  private async saveRestoredFiles(files: VaultFile[]): Promise<void> {
    try {
      await this.store.saveFiles(files);
      await this.loadFiles();
      this.snackBar.open(
        files.length === 1 ? '1 file restored' : `${files.length} files restored`,
        'Dismiss',
        { duration: 3000 }
      );
    } catch (error) {
      console.error('Could not restore LocalVault backup', error);
      this.snackBar.open('Could not restore the backup. Check available browser storage.', 'Dismiss', { duration: 4500 });
    }
  }

  private async blobToBase64(blob: Blob): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== 'string') {
          reject(new Error('Could not read a stored file for backup.'));
          return;
        }
        const separator = reader.result.indexOf(',');
        resolve(reader.result.slice(separator + 1));
      };
      reader.onerror = () => reject(reader.error ?? new Error('Could not read a stored file for backup.'));
      reader.readAsDataURL(blob);
    });
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private isBackupPayload(value: unknown): value is { format: 'localvault-backup'; version: 1; files: unknown[] } {
    return this.isRecord(value) &&
      value['format'] === 'localvault-backup' &&
      value['version'] === 1 &&
      Array.isArray(value['files']);
  }

  private decodeBackupFile(value: unknown): VaultFile {
    if (!this.isRecord(value)) {
      throw new Error('The backup contains an invalid file record.');
    }

    const id = value['id'];
    const name = value['name'];
    const type = value['type'];
    const size = value['size'];
    const lastModified = value['lastModified'];
    const addedAt = value['addedAt'];
    const folderId = value['folderId'];
    const favorite = value['favorite'];
    const trashed = value['trashed'];
    const data = value['data'];

    if (
      typeof id !== 'string' || !id ||
      typeof name !== 'string' ||
      typeof type !== 'string' ||
      typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0 ||
      typeof lastModified !== 'number' || !Number.isFinite(lastModified) ||
      typeof addedAt !== 'number' || !Number.isFinite(addedAt) ||
      (folderId !== null && typeof folderId !== 'string') ||
      typeof favorite !== 'boolean' ||
      typeof trashed !== 'boolean' ||
      typeof data !== 'string'
    ) {
      throw new Error('The backup contains invalid file information.');
    }

    let binary: string;
    try {
      binary = atob(data);
    } catch {
      throw new Error(`The backup data for "${name}" is damaged.`);
    }

    if (binary.length !== size) {
      throw new Error(`The backup data for "${name}" is incomplete.`);
    }

    const parts: BlobPart[] = [];
    for (let offset = 0; offset < binary.length; offset += 0x8000) {
      const segment = binary.slice(offset, offset + 0x8000);
      const bytes = new Uint8Array(segment.length);
      for (let index = 0; index < segment.length; index += 1) {
        bytes[index] = segment.charCodeAt(index);
      }
      parts.push(bytes.buffer as ArrayBuffer);
    }

    return {
      id,
      name,
      type: type || 'application/octet-stream',
      size,
      lastModified,
      addedAt,
      folderId,
      favorite,
      trashed,
      blob: new Blob(parts, { type: type || 'application/octet-stream' })
    };
  }

  openPreview(file: VaultFile): void {
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);

    this.activePreview.set(file);
    this.previewText.set(this.isText(file) ? 'Loading preview…' : '');
    this.originalPreviewText.set('');
    this.previewLoading.set(this.isText(file));
    this.savingText.set(false);
    this.previewUrl = URL.createObjectURL(file.blob);
    this.previewSafeUrl = this.sanitizer.bypassSecurityTrustResourceUrl(this.previewUrl);

    const dialogRef = this.dialog.open(this.previewDialog, {
      width: '860px',
      maxWidth: 'calc(100vw - 32px)',
      maxHeight: '90vh',
      panelClass: 'file-preview-dialog',
      autoFocus: false
    });

    dialogRef.afterClosed().subscribe(() => {
      if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
      this.previewUrl = '';
      this.previewSafeUrl = '';
      this.activePreview.set(null);
      this.previewText.set('');
      this.originalPreviewText.set('');
      this.previewLoading.set(false);
      this.savingText.set(false);
    });

    if (this.isText(file)) {
      const canEdit = this.isEditableText(file);
      const readLimit = canEdit ? file.size : 500_000;
      void file.blob.slice(0, readLimit).text().then(content => {
        if (this.activePreview()?.id !== file.id) return;
        const suffix = canEdit
          ? ''
          : '\n\n[This file is too large to edit here. Download it to make changes.]';
        const displayText = content + suffix;
        this.previewText.set(displayText);
        this.originalPreviewText.set(displayText);
        this.previewLoading.set(false);
      }).catch(error => {
        console.error('Could not read text preview', error);
        if (this.activePreview()?.id === file.id) {
          this.previewText.set('This file could not be previewed.');
          this.originalPreviewText.set('This file could not be previewed.');
          this.previewLoading.set(false);
        }
      });
    }
  }

  isEditableText(file: VaultFile): boolean {
    return this.isText(file) && file.size <= this.maxEditableTextBytes;
  }

  updatePreviewText(event: Event): void {
    const target = event.target;
    if (target instanceof HTMLTextAreaElement) {
      this.previewText.set(target.value);
    }
  }

  hasUnsavedTextChanges(): boolean {
    return this.previewText() !== this.originalPreviewText();
  }

  async saveTextFile(): Promise<void> {
    const file = this.activePreview();
    if (
      !file ||
      !this.isEditableText(file) ||
      this.previewLoading() ||
      this.savingText() ||
      !this.hasUnsavedTextChanges()
    ) {
      return;
    }

    this.savingText.set(true);
    try {
      const content = this.previewText();
      const blob = new Blob([content], {
        type: file.type || 'text/plain;charset=utf-8'
      });
      const updatedFile: VaultFile = {
        ...file,
        size: blob.size,
        lastModified: Date.now(),
        blob
      };

      await this.store.saveFile(updatedFile);
      this.activePreview.set(updatedFile);
      this.originalPreviewText.set(content);
      await this.loadFiles();
      this.snackBar.open('File saved', 'Dismiss', { duration: 2200 });
    } catch (error) {
      console.error('Could not save edited text file', error);
      this.snackBar.open('Could not save this file. Check available browser storage.', 'Dismiss', { duration: 4000 });
    } finally {
      this.savingText.set(false);
    }
  }

  isImage(file: VaultFile): boolean {
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    return file.type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif'].includes(extension);
  }

  isPdf(file: VaultFile): boolean {
    return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  }

  isVideo(file: VaultFile): boolean {
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    return file.type.startsWith('video/') || ['mp4', 'webm', 'ogv', 'mov'].includes(extension);
  }

  isAudio(file: VaultFile): boolean {
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    return file.type.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'].includes(extension);
  }

  isText(file: VaultFile): boolean {
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    return file.type.startsWith('text/') ||
      ['txt', 'md', 'csv', 'json', 'xml', 'log', 'yaml', 'yml', 'ini', 'html', 'css', 'js', 'ts'].includes(extension);
  }

  downloadFile(file: VaultFile): void {
    const url = URL.createObjectURL(file.blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  fileIcon(file: VaultFile): string {
    if (file.type.startsWith('image/')) return 'image';
    if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) return 'picture_as_pdf';
    if (file.type.startsWith('video/')) return 'movie';
    if (file.type.startsWith('audio/')) return 'audio_file';
    if (file.type.startsWith('text/')) return 'description';
    return 'insert_drive_file';
  }

  formatBytes(bytes: number): string {
    if (bytes === 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    return `${(bytes / Math.pow(1024, exponent)).toFixed(exponent === 0 ? 0 : 1)} ${units[exponent]}`;
  }
}