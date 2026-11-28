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
    MatTooltipModule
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

  readonly deletingFile = signal<VaultFile | null>(null);
  readonly files = signal<VaultFile[]>([]);
  readonly loading = signal(true);
  readonly darkMode = signal(false);
  readonly activePreview = signal<VaultFile | null>(null);
  readonly previewText = signal('');

  previewUrl: string | null = null;
  previewSafeUrl: SafeResourceUrl | null = null;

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

  openPreview(file: VaultFile): void {
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);

    this.activePreview.set(file);
    this.previewText.set(this.isText(file) ? 'Loading preview…' : '');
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
      this.previewUrl = null;
      this.previewSafeUrl = null;
      this.activePreview.set(null);
      this.previewText.set('');
    });

    if (this.isText(file)) {
      void file.blob.slice(0, 500_000).text().then(content => {
        if (this.activePreview()?.id !== file.id) return;
        const suffix = file.size > 500_000 ? '\n\n[Preview truncated. Download the file to see the rest.]' : '';
        this.previewText.set(content + suffix);
      }).catch(error => {
        console.error('Could not read text preview', error);
        if (this.activePreview()?.id === file.id) {
          this.previewText.set('This file could not be previewed.');
        }
      });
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