import { resolveAddress } from '../../../shared/files'

/** Turns the address of an image or video in a post into something the window may load. */
export function mediaUrl(address: string, folder: string): string {
  const path = resolveAddress(address, folder)
  return path === null ? address.replace(/^<|>$/g, '') : `library-file://library/${path.split('/').map(encodeURIComponent).join('/')}`
}
