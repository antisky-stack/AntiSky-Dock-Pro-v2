//! Lightweight native Windows 10/11 Bluetooth device battery reader using `cfgmgr32.dll`
//! (`DEVPKEY_Bluetooth_Battery`). Zero PowerShell, zero external dependencies, 0% CPU when idle.

use serde::Serialize;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BluetoothBatteryItem {
    pub name: String,
    pub battery: u8,
    pub connected: bool,
}

#[cfg(target_os = "windows")]
pub fn list_bluetooth_batteries() -> Vec<BluetoothBatteryItem> {
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Guid {
        data1: u32,
        data2: u16,
        data3: u16,
        data4: [u8; 8],
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct DevPropKey {
        fmtid: Guid,
        pid: u32,
    }

    const CR_SUCCESS: u32 = 0;
    const CM_GETIDLIST_FILTER_PRESENT: u32 = 0x0000_0100;
    const CM_LOCATE_DEVNODE_NORMAL: u32 = 0;

    // DEVPKEY_Bluetooth_Battery = {104EA319-6EE2-4701-BD47-8DDBF425BBE5}, 2 (BYTE 0..100)
    const DEVPKEY_BT_BATTERY: DevPropKey = DevPropKey {
        fmtid: Guid {
            data1: 0x104EA319,
            data2: 0x6EE2,
            data3: 0x4701,
            data4: [0xBD, 0x47, 0x8D, 0xDB, 0xF4, 0x25, 0xBB, 0xE5],
        },
        pid: 2,
    };

    // DEVPKEY_Device_FriendlyName = {A45C254E-DF1C-4EFD-8020-67D146A850E0}, 14 (STRING)
    const DEVPKEY_FRIENDLY_NAME: DevPropKey = DevPropKey {
        fmtid: Guid {
            data1: 0xA45C254E,
            data2: 0xDF1C,
            data3: 0x4EFD,
            data4: [0x80, 0x20, 0x67, 0xD1, 0x46, 0xA8, 0x50, 0xE0],
        },
        pid: 14,
    };

    // DEVPKEY_Device_DeviceDesc = {A45C254E-DF1C-4EFD-8020-67D146A850E0}, 2 (STRING fallback)
    const DEVPKEY_DEVICE_DESC: DevPropKey = DevPropKey {
        fmtid: Guid {
            data1: 0xA45C254E,
            data2: 0xDF1C,
            data3: 0x4EFD,
            data4: [0x80, 0x20, 0x67, 0xD1, 0x46, 0xA8, 0x50, 0xE0],
        },
        pid: 2,
    };

    // DEVPKEY_Device_IsConnected = {83DA6326-97A6-4088-9453-A1923F573B29}, 15 (BOOLEAN i8)
    const DEVPKEY_IS_CONNECTED: DevPropKey = DevPropKey {
        fmtid: Guid {
            data1: 0x83DA6326,
            data2: 0x97A6,
            data3: 0x4088,
            data4: [0x94, 0x53, 0xA1, 0x92, 0x3F, 0x57, 0x3B, 0x29],
        },
        pid: 15,
    };

    #[link(name = "cfgmgr32")]
    extern "system" {
        fn CM_Get_Device_ID_List_SizeW(pul_len: *mut u32, psz_filter: *const u16, ul_flags: u32) -> u32;
        fn CM_Get_Device_ID_ListW(
            psz_filter: *const u16,
            buffer: *mut u16,
            buffer_len: u32,
            ul_flags: u32,
        ) -> u32;
        fn CM_Locate_DevNodeW(pdn_dev_inst: *mut u32, p_device_id: *const u16, ul_flags: u32) -> u32;
        fn CM_Get_DevNode_PropertyW(
            dn_dev_inst: u32,
            property_key: *const DevPropKey,
            property_type: *mut u32,
            property_buffer: *mut u8,
            property_buffer_size: *mut u32,
            ul_flags: u32,
        ) -> u32;
    }

    fn read_wide_prop(dev_inst: u32, key: &DevPropKey) -> Option<String> {
        unsafe {
            let mut prop_type: u32 = 0;
            let mut buf_size: u32 = 0;
            let _ = CM_Get_DevNode_PropertyW(
                dev_inst,
                key,
                &mut prop_type,
                std::ptr::null_mut(),
                &mut buf_size,
                0,
            );
            if buf_size < 2 || buf_size > 1024 {
                return None;
            }
            let mut raw = vec![0u8; buf_size as usize];
            if CM_Get_DevNode_PropertyW(
                dev_inst,
                key,
                &mut prop_type,
                raw.as_mut_ptr(),
                &mut buf_size,
                0,
            ) != CR_SUCCESS
            {
                return None;
            }
            let u16s: Vec<u16> = raw
                .chunks_exact(2)
                .map(|c| u16::from_le_bytes([c[0], c[1]]))
                .take_while(|&v| v != 0)
                .collect();
            let s = OsString::from_wide(&u16s).to_string_lossy().trim().to_string();
            if s.is_empty() { None } else { Some(s) }
        }
    }

    let mut out: Vec<BluetoothBatteryItem> = Vec::new();
    let mut seen_names = std::collections::HashSet::<String>::new();

    unsafe {
        let mut len: u32 = 0;
        if CM_Get_Device_ID_List_SizeW(&mut len, std::ptr::null(), CM_GETIDLIST_FILTER_PRESENT)
            != CR_SUCCESS
            || len < 2
        {
            return out;
        }
        let mut buf = vec![0u16; len as usize];
        if CM_Get_Device_ID_ListW(
            std::ptr::null(),
            buf.as_mut_ptr(),
            len,
            CM_GETIDLIST_FILTER_PRESENT,
        ) != CR_SUCCESS
        {
            return out;
        }

        // Parse double-null-terminated multi-string of PnP device instance IDs
        let mut start = 0usize;
        while start < buf.len() {
            let Some(rel_end) = buf[start..].iter().position(|&c| c == 0) else {
                break;
            };
            if rel_end == 0 {
                break;
            }
            let id_slice = &buf[start..start + rel_end];
            start += rel_end + 1;

            // Fast prefix filter: only inspect Bluetooth / BTHENUM / BTHLE devices
            let id_str = OsString::from_wide(id_slice).to_string_lossy().to_uppercase();
            if !id_str.starts_with("BTH") {
                continue;
            }

            let mut id_nul = id_slice.to_vec();
            id_nul.push(0);
            let mut dev_inst: u32 = 0;
            if CM_Locate_DevNodeW(&mut dev_inst, id_nul.as_ptr(), CM_LOCATE_DEVNODE_NORMAL)
                != CR_SUCCESS
            {
                continue;
            }

            // Read battery byte (0..100)
            let mut prop_type: u32 = 0;
            let mut batt_val: u8 = 0;
            let mut batt_sz: u32 = 1;
            if CM_Get_DevNode_PropertyW(
                dev_inst,
                &DEVPKEY_BT_BATTERY,
                &mut prop_type,
                &mut batt_val,
                &mut batt_sz,
                0,
            ) != CR_SUCCESS
                || batt_val > 100
            {
                continue;
            }

            // Check connected state (default true if property absent on older Win10 BT stack)
            let mut conn_val: i8 = -1;
            let mut conn_sz: u32 = 1;
            let connected = if CM_Get_DevNode_PropertyW(
                dev_inst,
                &DEVPKEY_IS_CONNECTED,
                &mut prop_type,
                &mut conn_val as *mut i8 as *mut u8,
                &mut conn_sz,
                0,
            ) == CR_SUCCESS
            {
                conn_val != 0
            } else {
                true
            };
            if !connected {
                continue;
            }

            let raw_name = read_wide_prop(dev_inst, &DEVPKEY_FRIENDLY_NAME)
                .or_else(|| read_wide_prop(dev_inst, &DEVPKEY_DEVICE_DESC))
                .unwrap_or_else(|| "Bluetooth Device".to_string());

            // Clean common Windows HFP suffix like "AirPods Pro Hands-Free AG"
            let clean_name = raw_name
                .replace(" Hands-Free AG Audio", "")
                .replace(" Hands-Free AG", "")
                .replace(" Hands-Free", "")
                .replace(" Stereo", "")
                .trim()
                .to_string();
            let dedup_key = clean_name.to_lowercase();
            if seen_names.insert(dedup_key) {
                out.push(BluetoothBatteryItem {
                    name: clean_name,
                    battery: batt_val,
                    connected,
                });
            }
        }
    }

    out
}

#[cfg(not(target_os = "windows"))]
pub fn list_bluetooth_batteries() -> Vec<BluetoothBatteryItem> {
    Vec::new()
}
