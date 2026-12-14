const directories = new Set<string>();
const files = new Map<string, number>();

function uriFor(parts: (string | Directory | File)[]) {
  return parts.map(part => typeof part === 'string' ? part : part.uri).join('/').replace(/\/$/, '');
}

export function mockBookingPhoto(uri: string, size = 100) {
  files.set(uri, size);
}

export class Directory {
  uri: string;

  constructor(...parts: (string | Directory | File)[]) {
    this.uri = uriFor(parts);
  }

  get exists() {
    return directories.has(this.uri) || [...directories].some(uri => uri.startsWith(`${this.uri}/`));
  }

  create() {
    directories.add(this.uri);
  }

  delete() {
    for (const uri of directories) {
      if (uri === this.uri || uri.startsWith(`${this.uri}/`)) {
        directories.delete(uri);
      }
    }
    for (const uri of files.keys()) {
      if (uri.startsWith(`${this.uri}/`)) {
        files.delete(uri);
      }
    }
  }

  list() {
    return [...files.keys()].filter(uri => uri.startsWith(`${this.uri}/`)).map(uri => new File(uri));
  }
}

export class File {
  uri: string;

  constructor(...parts: (string | Directory | File)[]) {
    this.uri = uriFor(parts);
  }

  get exists() {
    return files.has(this.uri);
  }

  get name() {
    return this.uri.split('/').at(-1)!;
  }

  get extension() {
    return this.name.slice(this.name.lastIndexOf('.'));
  }

  get size() {
    return files.get(this.uri) ?? 0;
  }

  copy(destination: File) {
    files.set(destination.uri, this.size);
  }

  delete() {
    files.delete(this.uri);
  }
}

export const Paths = { document: new Directory('file:///document') };
