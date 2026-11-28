import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  TemplateRef,
  ViewChild,
  computed,
  inject,
  signal
} from '@angular/core';
import { A11yModule } from '@angular/cdk/a11y';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { SafeResourceUrl, DomSanitizer } from '@angular/platform-browser';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatDividerModule } from '@angular/material/divider';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatListModule } from '@angular/material/list';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { LocalFileStore, VaultFile, VaultFolder } from './local-file-store.service';

type Section = 'all' | 'recent' | 'starred' | 'trash' | 'folder';
type SortMode = 'newest' | 'oldest' | 'name' | 'size';
type RemovalAction = 'trash' | 'permanent';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CommonModule,
    A11yModule,
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatDialogModule,
    MatDividerModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatListModule,
    MatMenuModule,
    MatProgressBarModule,
    MatSelectModule,
    MatSidenavModule,
    MatSnackBarModule,
    MatToolbarModule,
    MatTooltipModule
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AppComponent implements OnInit, OnDestroy {
  private readonly store = inject(LocalFileStore);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly sanitizer = inject(DomSanitizer);

  @ViewChild('folderDialog') folderDialog!: TemplateRef<unknown>;
  @ViewChild('confirmDialog') confirmDialog!: TemplateRef<unknown>;
  @ViewChild('previewDialog') previewDialog!: TemplateRef<unknown>;

  readonly files = signal<VaultFile[]>([]);
  readonly folders = signal<VaultFolder[]>([]);
  readonly activeSection = signal<Section>('all');
  readonly activeFolderId = signal<string | null>(null);
  readonly searchTerm = signal('');
  readonly sortMode = signal<SortMode>('newest');
  readonly viewMode = signal<'grid' | 'list'>('grid');
  readonly dragging = signal(false);
  readonly pendingRemovalAction = signal<RemovalAction>('trash');
  readonly activePreview = signal<VaultFile | null>(null);
  readonly previewText = signal('');
  readonly storageQuota = signal<number | null>(null);
  readonly folderNameControl = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(48)]
  });

  readonly totalStorage = computed(() =>
    this.files().reduce((total, file) => total + file.size, 0)
  );
  readonly fileCount = computed(() => this.files().filter(file => !file.trashed).length);
  readonly starredCount = computed(() => this.files().filter(file => !file.trashed && file.favorite).length);
  readonly trashCount = computed(() => this.files().filter(file => file.trashed).length);
  readonly storagePercent = computed(() => {
    const quota = this.storageQuota();
    return quota ? Math.min(100, (this.totalStorage() / quota) * 100) : 0;
  });
  readonly storageCaption = computed(() => {
    const quota = this.storageQuota();
    return quota ? this.formatBytes(quota) + ' browser quota' : 'Managed by your browser';
  });
  readonly activeTitle = computed(() => {
    if (this.activeSection() === 'folder') {
      return this.folders().find(folder => folder.id === this.activeFolderId())?.name ?? 'Folder';
    }
    const titles: Record<Exclude<Section, 'folder'>, string> = {
      all: 'My files',
      recent: 'Recent',
      starred: 'Starred',
      trash: 'Trash'
    };
    return titles[this.activeSection() as Exclude<Section, 'folder'>];
  });
  readonly activeDescription = computed(() => {
    const descriptions: Record<Section, string> = {
      all: 'Everything you have added to this browser.',
      recent: 'The files you added most recently.',
      starred: 'The files you want to keep close at hand.',
      trash: 'Items in trash stay here until you delete them permanently.',
      folder: 'Files collected in this folder.'
    };
    return descriptions[this.activeSection()];
  });
  readonly visibleFiles = computed(() => {
    const section = this.activeSection();
    let result = this.files().filter(file => section === 'trash' ? file.trashed : !file.trashed);

    if (section === 'starred') result = result.filter(file => file.favorite);
    if (section === 'folder') result = result.filter(file => file.folderId === this.activeFolderId());

    const query = this.searchTerm().trim().toLocaleLowerCase();
    if (query) result = result.filter(file => file.name.toLocaleLowerCase().includes(query));

    const sort = this.sortMode();
    result = [...result];
    if (sort === 'name') result.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === 'newest') result.sort((a, b) => b.addedAt - a.addedAt);
    if (sort === 'oldest') result.sort((a, b) => a.addedAt - b.addedAt);
    if (sort === 'size') result.sort((a, b) => b.size - a.size);
    return result;
  });

  previewUrl: string | null = null;
  previewSafeUrl: SafeResourceUrl | null = null;

  ngOnInit(): void {
    void this.loadData();
    void this.readBrowserQuota();
  }

  ngOnDestroy(): void {
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
  }

  private async loadData(): Promise<void> {
    try {
      const [files, folders] = await Promise.all([this.store.getFiles(), this.store.getFolders()]);
      this.files.set(files);
      this.folders.set(folders.sort((a, b) => a.name.localeCompare(b.name)));
    } catch (error) {
      console.error('LocalVault could not read IndexedDB', error);
      this.snackBar.open('Local storage could not be opened in this browser.', 'Dismiss', { duration: 5000 });
    }
  }

  private async readBrowserQuota(): Promise<void> {
    try {
      if (navigator.storage?.estimate) {
        const estimate = await navigator.storage.estimate();
        this.storageQuota.set(estimate.quota ?? null);
      }
    } catch {
      this.storageQuota.set(null);
    }
  }

  private async refreshFiles(): Promise<void> {
    this.files.set(await this.store.getFiles());
  }

  onSearch(event: Event): void {
    this.searchTerm.set((event.target as HTMLInputElement).value);
  }

  selectSection(section: Exclude<Section, 'folder'>): void {
    this.activeSection.set(section);
    this.activeFolderId.set(null);
  }

  openFolder(folder: VaultFolder): void {
    this.activeSection.set('folder');
    this.activeFolderId.set(folder.id);
    this.searchTerm.set('');
  }

  openFolderDialog(): void {
    this.folderNameControl.setValue('');
    const ref = this.dialog.open(this.folderDialog, { width: '420px', maxWidth: '92vw' });
    ref.afterClosed().subscribe((name: unknown) => {
      if (typeof name === 'string' && name.trim()) void this.createFolder(name.trim());
    });
  }

  submitFolder(): void {
    const name = this.folderNameControl.value.trim();
    if (!name || this.folderNameControl.invalid) return;
    this.dialog.closeAll();
    void this.createFolder(name);
  }

  private async createFolder(name: string): Promise<void> {
    const folder: VaultFolder = { id: crypto.randomUUID(), name, createdAt: Date.now() };
    try {
      await this.store.saveFolder(folder);
      this.folders.update(current => [...current, folder].sort((a, b) => a.name.localeCompare(b.name)));
      this.openFolder(folder);
      this.snackBar.open('Folder created', 'Dismiss', { duration: 2500 });
    } catch (error) {
      console.error('Could not create folder', error);
      this.snackBar.open('Could not create the folder.', 'Dismiss', { duration: 3500 });
    }
  }

  triggerFilePicker(picker: HTMLInputElement): void {
    picker.click();
  }

  async handleFileInput(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    await this.addFiles(input.files);
    input.value = '';
  }

  async addFiles(input: FileList | File[] | null): Promise<void> {
    if (!input || input.length === 0) return;
    const sources = Array.from(input);
    const targetFolderId = this.activeSection() === 'folder' ? this.activeFolderId() : null;
    let added = 0;

    try {
      for (const source of sources) {
        const file: VaultFile = {
          id: crypto.randomUUID(),
          name: source.name,
          type: source.type || 'application/octet-stream',
          size: source.size,
          lastModified: source.lastModified,
          addedAt: Date.now(),
          folderId: targetFolderId,
          favorite: false,
          trashed: false,
          blob: source
        };
        await this.store.saveFile(file);
        added += 1;
      }
      await this.refreshFiles();
      if (targetFolderId) {
        this.activeSection.set('folder');
        this.activeFolderId.set(targetFolderId);
      } else {
        this.activeSection.set('all');
        this.activeFolderId.set(null);
      }
      this.snackBar.open(added + (added === 1 ? ' file added to LocalVault' : ' files added to LocalVault'), 'Dismiss', { duration: 3000 });
    } catch (error) {
      console.error('File import failed', error);
      await this.refreshFiles();
      this.snackBar.open('Some files could not be saved. Check your browser storage space and try again.', 'Dismiss', { duration: 5000 });
    }
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    if (event.dataTransfer?.types.includes('Files')) this.dragging.set(true);
  }

  onDragLeave(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
  }

  async onDrop(event: DragEvent): Promise<void> {
    event.preventDefault();
    this.dragging.set(false);
    await this.addFiles(event.dataTransfer?.files ?? null);
  }

  toggleFavorite(file: VaultFile): void {
    void this.updateFile({ ...file, favorite: !file.favorite });
  }

  async restoreFile(file: VaultFile): Promise<void> {
    await this.updateFile({ ...file, trashed: false });
    this.snackBar.open('File restored', 'Dismiss', { duration: 2500 });
  }

  requestRemoval(file: VaultFile, action: RemovalAction): void {
    this.pendingRemovalAction.set(action);
    const ref: MatDialogRef<unknown> = this.dialog.open(this.confirmDialog, {
      width: '420px',
      maxWidth: '92vw'
    });
    ref.afterClosed().subscribe((confirmed: unknown) => {
      if (confirmed !== true) return;
      if (action === 'trash') {
        void this.updateFile({ ...file, trashed: true });
        this.snackBar.open('Moved to trash', 'Undo', { duration: 4500 }).onAction().subscribe(() => {
          void this.restoreFile(file);
        });
      } else {
        void this.store.deleteFile(file.id).then(() => this.refreshFiles()).then(() => {
          this.snackBar.open('File deleted permanently', 'Dismiss', { duration: 2500 });
        }).catch(error => {
          console.error('Could not permanently delete file', error);
          this.snackBar.open('Could not delete this file.', 'Dismiss', { duration: 3500 });
        });
      }
    });
  }

  moveFileToFolder(file: VaultFile, folderId: string | null): void {
    void this.updateFile({ ...file, folderId });
    const folderName = this.folders().find(folder => folder.id === folderId)?.name ?? 'My files';
    this.snackBar.open('Moved to ' + folderName, 'Dismiss', { duration: 2500 });
  }

  private async updateFile(file: VaultFile): Promise<void> {
    try {
      await this.store.saveFile(file);
      await this.refreshFiles();
    } catch (error) {
      console.error('Could not update file', error);
      this.snackBar.open('The file could not be updated.', 'Dismiss', { duration: 3500 });
    }
  }

  downloadFile(file: VaultFile): void {
    const url = URL.createObjectURL(file.blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = file.name;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  openPreview(file: VaultFile): void {
    this.activePreview.set(file);
    this.previewText.set('');
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
    this.previewUrl = URL.createObjectURL(file.blob);
    this.previewSafeUrl = this.sanitizer.bypassSecurityTrustResourceUrl(this.previewUrl);

    if (this.isText(file)) {
      void file.blob.slice(0, 250_000).text().then(text => this.previewText.set(text));
    }

    const ref = this.dialog.open(this.previewDialog, {
      width: '900px',
      maxWidth: '94vw',
      maxHeight: '92vh',
      panelClass: 'vault-preview-panel',
      autoFocus: false
    });
    ref.afterClosed().subscribe(() => {
      if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
      this.previewUrl = null;
      this.previewSafeUrl = null;
      this.activePreview.set(null);
      this.previewText.set('');
    });
  }

  isImage(file: VaultFile): boolean {
    return file.type.startsWith('image/');
  }

  isPdf(file: VaultFile): boolean {
    return file.type === 'application/pdf' || file.name.toLocaleLowerCase().endsWith('.pdf');
  }

  isVideo(file: VaultFile): boolean {
    return file.type.startsWith('video/');
  }

  isAudio(file: VaultFile): boolean {
    return file.type.startsWith('audio/');
  }

  isText(file: VaultFile): boolean {
    const extension = file.name.split('.').pop()?.toLocaleLowerCase() ?? '';
    return file.type.startsWith('text/') || ['json', 'md', 'csv', 'xml', 'html', 'css', 'js', 'ts', 'log'].includes(extension);
  }

  fileIcon(file: VaultFile): string {
    if (this.isImage(file)) return 'image';
    if (this.isPdf(file)) return 'picture_as_pdf';
    if (this.isVideo(file)) return 'movie';
    if (this.isAudio(file)) return 'audio_file';
    const extension = file.name.split('.').pop()?.toLocaleLowerCase();
    if (['zip', 'rar', '7z', 'tar', 'gz'].includes(extension ?? '')) return 'folder_zip';
    if (this.isText(file)) return 'description';
    return 'draft';
  }

  fileType(file: VaultFile): string {
    if (this.isImage(file)) return 'Image';
    if (this.isPdf(file)) return 'PDF';
    if (this.isVideo(file)) return 'Video';
    if (this.isAudio(file)) return 'Audio';
    if (this.isText(file)) return 'Document';
    return 'File';
  }

  formatBytes(bytes: number): string {
    if (bytes === 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    return (bytes / Math.pow(1024, exponent)).toFixed(exponent === 0 ? 0 : 1) + ' ' + units[exponent];
  }
}