export function toPlainEnglish(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error);
  const lower = msg.toLowerCase();

  if (lower.includes('port is already allocated') || lower.includes('address already in use')) {
    return 'Port 8000 is in use by another app. Stop it or change the port and try again.';
  }
  if (lower.includes('no space left on device')) {
    return 'Your disk is full. Free up some space and try again.';
  }
  if (lower.includes('permission denied')) {
    return 'Permission denied. Try running with sufficient permissions.';
  }
  if (lower.includes('cannot connect to the docker daemon') || lower.includes('docker daemon')) {
    return 'Docker is not running. Please start Docker Desktop and try again.';
  }
  if (lower.includes('docker: not found') || lower.includes('docker: command not found')) {
    return 'Docker is not installed. Please install Docker Desktop from docker.com and try again.';
  }
  if (lower.includes('services didn\'t start') || lower.includes('api container crashed')) {
    return msg; // already contains logs from waitForHealthy
  }

  return 'Something went wrong during generation. Your project folder has been cleaned up. Try again with a simpler description.';
}
