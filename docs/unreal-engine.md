# Unreal Engine files

What the readers in `src/core/games/unreal/` read, for the modules of games made with Unreal
Engine 5. Formats were worked out in December 2026 from the games' own files; no code from
other tools was used. What a game puts in these files is in the game's own document.

## Saves

A GVAS file (`gvas.ts`) holds `GVAS`, save version 3, UE4 and UE5 package versions,
engine version, branch, custom versions, the class name and one more byte, then tagged
properties up to `None`. Each tag is the name, the complete type name as a tree (name,
parameter count, parameters), the value size and a flag byte (array index, GUID,
extensions, binary struct, boolean value), then the value. A value this reader does not
know, or that does not fit in its size, is skipped by that size, and the property is there
without a value. Of the structs with a binary form, dates (ticks of 100 ns since the year 1)
and gameplay tag containers (a count, then the tags) are read.

A game can write data of its own after the properties, or nest whole structures in byte
arrays: `readGvas` says where the properties end, and `Reader` and `readProps` are there for
the module to read the rest.

## Archives

A `.pak` of version 11 or 12, index not encrypted (`pak.ts`):

- Footer, 221 bytes from the end: encryption GUID (16), encrypted index flag, magic
  `0x5A6F12E1`, version, index offset and size (u64), hash (20), five compression method
  names of 32 bytes.
- Index: mount point, entry count, path hash seed, an optional path hash index (offset,
  size, hash), the full directory index (offset, size, hash), then the encoded entries.
- Full directory index: folders, each with its files and the offset of their encoded
  entry. An encoded entry packs in a u32 the block size (`(bits & 0x3F) << 11`, or a u32
  after it when `0x3F`), the block count (`bits >> 6 & 0xFFFF`), the encrypted flag (bit
  22), the method (`bits >> 23 & 0x3F`) and whether offset, size and compressed size fit
  in 32 bits (bits 31, 30, 29); the numbers follow.
- At the entry's offset, the data area repeats the entry: offset, size, size, method,
  hash (48 bytes), then for compressed entries the block count and each block's start
  and end, relative to the entry; then the encrypted flag and the block size. The blocks
  follow.

Files are stored as they are or in Oodle blocks, which `Io.decompressOodle` decompresses; it
is only there in the app, not from the command line.

## Texts

A `.locres` of version 2 or 3 (`locres.ts`) holds the game's texts in one language: magic,
version, offset of the string table, entry count, then namespaces (hash, name, keys: hash,
key, source hash, string index). The string table holds each string and, in version 3, its
reference count.
