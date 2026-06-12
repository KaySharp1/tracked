declare module 'piexifjs' {
  interface ExifDict {
    '0th':    Record<number, unknown>
    Exif:     Record<number, unknown>
    GPS:      Record<number, unknown>
    Interop:  Record<number, unknown>
    '1st':    Record<number, unknown>
    thumbnail: string | null
  }

  const piexif: {
    load(data: string): ExifDict
    dump(exif: ExifDict): string
    insert(exif: string, jpeg: string): string
    remove(jpeg: string): string
    ImageIFD: Record<string, number>
    ExifIFD:  Record<string, number>
    GPSIFD:   Record<string, number>
  }

  export = piexif
}
