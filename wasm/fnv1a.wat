;; FNV-1a 32-bit hash over a byte range of linear memory.
;; Used for fast, stable article fingerprints (de-duplication keys and search-index ids).
;;
;; Exports:
;;   memory                      1 page (64 KiB) of linear memory; the JS side writes UTF-8 bytes at offset 0
;;   fnv1a(ptr: i32, len: i32)   returns the 32-bit hash (interpret as unsigned in JS with >>> 0)
;;
;; The checked-in fnv1a.wasm was assembled from this source (see wasm/README.md).
(module
  (memory (export "memory") 1)

  (func (export "fnv1a") (param $ptr i32) (param $len i32) (result i32)
    (local $h i32)
    (local $i i32)
    i32.const -2128831035        ;; 0x811C9DC5, the FNV offset basis
    local.set $h
    block $done
      loop $next
        local.get $i
        local.get $len
        i32.ge_u
        br_if $done
        local.get $h
        local.get $ptr
        local.get $i
        i32.add
        i32.load8_u
        i32.xor
        i32.const 16777619       ;; 0x01000193, the FNV prime
        i32.mul
        local.set $h
        local.get $i
        i32.const 1
        i32.add
        local.set $i
        br $next
      end
    end
    local.get $h)
)
