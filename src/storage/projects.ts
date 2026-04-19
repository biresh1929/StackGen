import * as fs from 'fs/promises';
import * as path from 'path';
import { PROJECTS_DIR } from './index';

export interface ProjectServices {
  api: string;
  docs: string;
  db: string;
}

export interface Project {
  name: string;
  description: string;
  validatedSpec: unknown;
  outputPath: string;
  status: 'generating' | 'ready' | 'error';
  createdAt: string;
  services: ProjectServices;
  conversationId?: string;
}

export async function readProject(name: string): Promise<Project | null> {
  try {
    const filePath = path.join(PROJECTS_DIR, `${name}.json`);
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw) as Project;
  } catch {
    return null;
  }
}

export async function writeProject(project: Project): Promise<void> {
  const filePath = path.join(PROJECTS_DIR, `${project.name}.json`);
  await fs.writeFile(filePath, JSON.stringify(project, null, 2), 'utf8');
}
