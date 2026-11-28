import { Injectable } from '@angular/core';

export interface VaultFile {
  id: string;
  name: string;
  type: string;
  size: number;
  lastModified: number;
  addedAt: number;
  folderId: string | null;
  favorite: boolean;
  trashed: boolean;
  blob: Blob;
}

export interface VaultFolder {
  id: string;
  name: string;
  createdAt: number;
}

@Injectable({ providedIn: 'root' })
export class LocalFileStore {
  private readonly databaseName = 'localvault-browser-storage';
  private databasePromise: Promise<IDBDatabase> | null = null;

  private openDatabase(): Promise<IDBDatabase> {
    if (this.databasePromise) return this.databasePromise;

    this.databasePromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('This browser does not support local file storage.'));
        return;
      }

      const request = indexedDB.open(this.databaseName, 1);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains('files')) {
          database.createObjectStore('files', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('folders')) {
          database.createObjectStore('folders', { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Could not open local storage.'));
      request.onblocked = () => reject(new Error('LocalVault storage is busy in another tab. Close other LocalVault tabs and try again.'));
    });

    return this.databasePromise;
  }

  private async request<T>(
    storeName: 'files' | 'folders',
    mode: IDBTransactionMode,
    createRequest: (store: IDBObjectStore) => IDBRequest<T>
  ): Promise<T> {
    const database = await this.openDatabase();
    return new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(storeName, mode);
      const request = createRequest(transaction.objectStore(storeName));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('A local storage operation failed.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('The local storage transaction was interrupted.'));
    });
  }

  getFiles(): Promise<VaultFile[]> {
    return this.request<VaultFile[]>('files', 'readonly', store => store.getAll());
  }

  saveFile(file: VaultFile): Promise<IDBValidKey> {
    return this.request<IDBValidKey>('files', 'readwrite', store => store.put(file));
  }

  saveFiles(files: VaultFile[]): Promise<void> {
    return this.openDatabase().then(database => new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('files', 'readwrite');
      const store = transaction.objectStore('files');

      for (const file of files) {
        store.put(file);
      }

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not restore files.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('The restore operation was interrupted.'));
    }));
  }

  deleteFile(id: string): Promise<void> {
    return this.request<undefined>('files', 'readwrite', store => store.delete(id)).then(() => undefined);
  }

  getFolders(): Promise<VaultFolder[]> {
    return this.request<VaultFolder[]>('folders', 'readonly', store => store.getAll());
  }

  saveFolder(folder: VaultFolder): Promise<IDBValidKey> {
    return this.request<IDBValidKey>('folders', 'readwrite', store => store.put(folder));
  }
}