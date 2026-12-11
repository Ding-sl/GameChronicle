//! Windows' credential store (the Credential Manager), for the keys of writing servers:
//! one generic credential per server, encrypted by Windows for the current user.

#[cfg(windows)]
mod store {
    use windows_sys::Win32::Foundation::{ERROR_NOT_FOUND, GetLastError};
    use windows_sys::Win32::Security::Credentials::{
        CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC, CREDENTIALW, CredDeleteW, CredFree,
        CredReadW, CredWriteW,
    };

    fn target(server: &str) -> Vec<u16> {
        format!("GameChronicle:{server}\0").encode_utf16().collect()
    }

    fn last_error() -> Option<String> {
        // SAFETY: reads the calling thread's last error code.
        match unsafe { GetLastError() } {
            ERROR_NOT_FOUND => None,
            code => Some(format!("Windows' credential store failed (error {code})")),
        }
    }

    pub fn read(server: &str) -> Result<Option<String>, String> {
        let target = target(server);
        let mut credential: *mut CREDENTIALW = std::ptr::null_mut();
        // SAFETY: `target` is NUL-terminated and outlives the call; on success the pointer
        // is valid until CredFree, and its blob holds CredentialBlobSize bytes.
        unsafe {
            if CredReadW(target.as_ptr(), CRED_TYPE_GENERIC, 0, &mut credential) == 0 {
                return last_error().map_or(Ok(None), Err);
            }
            let size = (*credential).CredentialBlobSize as usize;
            let key = if size == 0 {
                Vec::new()
            } else {
                std::slice::from_raw_parts((*credential).CredentialBlob, size).to_vec()
            };
            CredFree(credential.cast());
            String::from_utf8(key).map(Some).map_err(|e| e.to_string())
        }
    }

    pub fn write(server: &str, key: &str) -> Result<(), String> {
        let mut target = target(server);
        let mut blob = key.as_bytes().to_vec();
        // SAFETY: a credential of zeros is valid (null pointers, no flags); the buffers it
        // points to outlive the call, which copies them.
        unsafe {
            let mut credential: CREDENTIALW = std::mem::zeroed();
            credential.Type = CRED_TYPE_GENERIC;
            credential.TargetName = target.as_mut_ptr();
            credential.CredentialBlobSize = blob.len() as u32;
            credential.CredentialBlob = blob.as_mut_ptr();
            credential.Persist = CRED_PERSIST_LOCAL_MACHINE;
            if CredWriteW(&credential, 0) == 0 {
                return Err(last_error().unwrap_or_else(|| "the key was not kept".into()));
            }
        }
        Ok(())
    }

    /// Removing a key that is not there is fine.
    pub fn remove(server: &str) -> Result<(), String> {
        let target = target(server);
        // SAFETY: `target` is NUL-terminated and outlives the call.
        if unsafe { CredDeleteW(target.as_ptr(), CRED_TYPE_GENERIC, 0) } == 0 {
            return last_error().map_or(Ok(()), Err);
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod store {
    pub fn read(_server: &str) -> Result<Option<String>, String> {
        Ok(None)
    }

    pub fn write(_server: &str, _key: &str) -> Result<(), String> {
        Err("keys can only be kept on Windows".into())
    }

    pub fn remove(_server: &str) -> Result<(), String> {
        Ok(())
    }
}

pub use store::{read, remove, write};
