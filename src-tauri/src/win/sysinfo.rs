use serde::Serialize;
use std::sync::OnceLock;
use sysinfo::{Components, System};

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemStats {
    pub cpu: u32,
    pub cpu_temp: Option<u32>,
    pub ram: u32,
    pub ram_used_gb: f32,
    pub ram_total_gb: f32,
    pub gpu: Option<u32>,
    pub temp: Option<u32>,
}

/// Zero-process in-memory NVIDIA NVML client (loads `nvml.dll` once instead of spawning `nvidia-smi.exe`).
/// Eliminates the periodic CPU spike caused by creating a child process every 2.5 seconds!
#[cfg(target_os = "windows")]
mod nvml {
    use super::OnceLock;
    use std::ffi::c_void;

    #[repr(C)]
    struct NvmlUtilization {
        gpu: u32,
        memory: u32,
    }

    type FnInit = unsafe extern "C" fn() -> i32;
    type FnGetHandle = unsafe extern "C" fn(u32, *mut *mut c_void) -> i32;
    type FnGetUtil = unsafe extern "C" fn(*mut c_void, *mut NvmlUtilization) -> i32;
    type FnGetTemp = unsafe extern "C" fn(*mut c_void, u32, *mut u32) -> i32;

    struct NvmlClient {
        device: *mut c_void,
        get_util: FnGetUtil,
        get_temp: FnGetTemp,
    }

    // Safety: NVML device handles and function pointers are thread-safe across calls.
    unsafe impl Send for NvmlClient {}
    unsafe impl Sync for NvmlClient {}

    static NVML: OnceLock<Option<NvmlClient>> = OnceLock::new();

    #[link(name = "kernel32")]
    extern "system" {
        fn LoadLibraryA(lp_lib_file_name: *const u8) -> *mut c_void;
        fn GetProcAddress(h_module: *mut c_void, lp_proc_name: *const u8) -> *mut c_void;
    }

    fn init_nvml() -> Option<NvmlClient> {
        unsafe {
            let mut hmod = LoadLibraryA(b"nvml.dll\0".as_ptr());
            if hmod.is_null() {
                hmod = LoadLibraryA(
                    b"C:\\Windows\\System32\\nvml.dll\0".as_ptr(),
                );
            }
            if hmod.is_null() {
                return None;
            }

            let init_ptr = GetProcAddress(hmod, b"nvmlInit_v2\0".as_ptr());
            let handle_ptr = GetProcAddress(hmod, b"nvmlDeviceGetHandleByIndex_v2\0".as_ptr());
            let util_ptr = GetProcAddress(hmod, b"nvmlDeviceGetUtilizationRates\0".as_ptr());
            let temp_ptr = GetProcAddress(hmod, b"nvmlDeviceGetTemperature\0".as_ptr());

            if init_ptr.is_null()
                || handle_ptr.is_null()
                || util_ptr.is_null()
                || temp_ptr.is_null()
            {
                return None;
            }

            let init_fn: FnInit = std::mem::transmute(init_ptr);
            let get_handle: FnGetHandle = std::mem::transmute(handle_ptr);
            let get_util: FnGetUtil = std::mem::transmute(util_ptr);
            let get_temp: FnGetTemp = std::mem::transmute(temp_ptr);

            if init_fn() != 0 {
                return None;
            }
            let mut dev: *mut c_void = std::ptr::null_mut();
            if get_handle(0, &mut dev) != 0 || dev.is_null() {
                return None;
            }

            Some(NvmlClient {
                device: dev,
                get_util,
                get_temp,
            })
        }
    }

    pub fn query() -> (Option<u32>, Option<u32>) {
        let Some(client) = NVML.get_or_init(init_nvml) else {
            return (None, None);
        };
        unsafe {
            let mut util = NvmlUtilization { gpu: 0, memory: 0 };
            let gpu = if (client.get_util)(client.device, &mut util) == 0 {
                Some(util.gpu.min(100))
            } else {
                None
            };
            let mut temp: u32 = 0;
            // NVML_TEMPERATURE_GPU = 0
            let t = if (client.get_temp)(client.device, 0, &mut temp) == 0 {
                Some(temp)
            } else {
                None
            };
            (gpu, t)
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod nvml {
    pub fn query() -> (Option<u32>, Option<u32>) {
        (None, None)
    }
}

pub struct SysMonitor {
    sys: System,
    components: Components,
}

impl SysMonitor {
    pub fn new() -> Self {
        let mut sys = System::new();
        sys.refresh_cpu_usage();
        sys.refresh_memory();
        let components = Components::new_with_refreshed_list();
        Self { sys, components }
    }

    fn read_cpu_temp(&mut self) -> Option<u32> {
        self.components.refresh(false);
        let mut best: Option<f32> = None;
        for c in &self.components {
            let Some(t) = c.temperature() else { continue };
            if !(18.0..=115.0).contains(&t) {
                continue;
            }
            let lbl = c.label().to_ascii_lowercase();
            if lbl.contains("cpu") || lbl.contains("package") || lbl.contains("core") || lbl.contains("tctl") || lbl.contains("tdie") {
                return Some(t.round() as u32);
            }
            if best.is_none() {
                best = Some(t);
            }
        }
        best.map(|t| t.round() as u32)
    }

    pub fn sample(&mut self) -> SystemStats {
        self.sys.refresh_cpu_usage();
        self.sys.refresh_memory();

        let cpu = self.sys.global_cpu_usage().round().clamp(0.0, 100.0) as u32;
        let cpu_temp = self.read_cpu_temp();
        let total_mem = self.sys.total_memory().max(1);
        let used_mem = self.sys.used_memory();
        let ram = ((used_mem as f64 / total_mem as f64) * 100.0)
            .round()
            .clamp(0.0, 100.0) as u32;
        let gb = 1024.0 * 1024.0 * 1024.0;
        let ram_used_gb = ((used_mem as f64 / gb) * 10.0).round() as f32 / 10.0;
        let ram_total_gb = ((total_mem as f64 / gb) * 10.0).round() as f32 / 10.0;
        let (gpu, temp) = nvml::query();

        SystemStats {
            cpu,
            cpu_temp,
            ram,
            ram_used_gb,
            ram_total_gb,
            gpu,
            temp,
        }
    }
}
