# Unreal Engine files

What the readers in `src/core/games/unreal/` read, for the modules of games made with Unreal
Engine 4 and 5. Formats were worked out in December 2026 from the games' own files; no code from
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
the module to read the rest. `values.ts` gets at the values read: a missing one has its default
value, one that could not be read, or is of another type than expected, is an error.

Unreal Engine 4 writes save version 2: no UE5 package version, and no byte after the class name.
Its tags are shorter: name, type, value size (i32), array index (i32), then what the type
needs, and a byte that says whether a GUID follows.

- A struct gives its name and a GUID; an array, a set, a byte or an enum, one type or enum
  name; a map, the types of its keys and of its values; a boolean, its value.
- An array of structs has one more tag before its first item, with the struct's name. Sets and
  maps do not name their structs: they are read as tagged properties, and a value that does
  not end where its tag says is left out.
- Vectors, rotators and quaternions are half the size.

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

An IoStore archive is a `.utoc` index beside a `.ucas` data file (`ioStore.ts`). One that is
encrypted, signed or split into several data files is refused.

A `.utoc` holds a header of 144 bytes (magic `-==--==--==--==-`, header size at 20, then the
counts and sizes of what follows), the files' ids (12 bytes each), their offsets and sizes in
the decompressed data (5 bytes each, highest first), hash tables, the blocks (offset 5 bytes,
compressed size 3, size 3, method 1, lowest first), the names of the compression methods, then the
directory index: a mount point, folders and files as linked lists, and their names. Blocks are
of 64 KiB, stored as they are or compressed with Oodle, which `Io.decompressOodle`
decompresses. Only the blocks of the wanted files are read, close ones together.

## Texts

A `.locres` of version 2 to 4 (`locres.ts`) holds the game's texts in one language: magic,
version, offset of the string table, entry count, then namespaces (hash, name, keys: hash,
key, source hash, string index). The string table holds each string and, from version
3, its reference count; in version 4, each key is followed by one more number, not used here.
