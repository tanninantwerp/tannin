import type { SupabaseClient } from '@supabase/supabase-js';
import { uploadMediaFile } from '@tannin/supabase';
import { shrinkImage } from './shrinkImage';

/**
 * Every image upload from the admin goes through here: shrunk in the browser
 * first (see shrinkImage.ts), then stored like before.
 */
export async function uploadPhoto(
  db: SupabaseClient,
  file: File,
  folder: Parameters<typeof uploadMediaFile>[2],
): Promise<string> {
  return uploadMediaFile(db, await shrinkImage(file), folder);
}
