import * as fs from 'fs/promises';
import * as path from 'path';

export interface FileOutput {
  filePath: string;
  content: string;
}

export async function writeFiles(files: FileOutput[], basePath: string): Promise<void> {
  for (const file of files) {
    const fullPath = path.join(basePath, file.filePath);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, file.content, 'utf8');

    // Make shell scripts executable
    if (file.filePath === 'entrypoint.sh') {
      await fs.chmod(fullPath, 0o755);
    }
  }
}
