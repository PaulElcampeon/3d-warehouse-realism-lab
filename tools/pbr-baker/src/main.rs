use std::env;
use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::Path;

const SIZE: usize = 1024;

// ─── Zero-Dependency Spec-Compliant PNG Writer (RGB8, uncompressed DEFLATE) ───

fn crc32(data: &[u8]) -> u32 {
    let mut crc: u32 = 0xFFFF_FFFF;
    for &b in data {
        crc ^= b as u32;
        for _ in 0..8 {
            if (crc & 1) != 0 {
                crc = (crc >> 1) ^ 0xEDB8_8320;
            } else {
                crc >>= 1;
            }
        }
    }
    !crc
}

fn adler32(data: &[u8]) -> u32 {
    const MOD: u32 = 65521;
    let mut a: u32 = 1;
    let mut b: u32 = 0;
    for &byte in data {
        a = (a + byte as u32) % MOD;
        b = (b + a) % MOD;
    }
    (b << 16) | a
}

fn write_chunk<W: Write>(w: &mut W, chunk_type: &[u8; 4], data: &[u8]) {
    w.write_all(&(data.len() as u32).to_be_bytes()).unwrap();
    w.write_all(chunk_type).unwrap();
    w.write_all(data).unwrap();
    let mut crc_buf = Vec::with_capacity(4 + data.len());
    crc_buf.extend_from_slice(chunk_type);
    crc_buf.extend_from_slice(data);
    w.write_all(&crc32(&crc_buf).to_be_bytes()).unwrap();
}

fn save_png_rgb(path: &Path, width: usize, height: usize, rgb: &[u8]) {
    let file = File::create(path).expect("failed to create png");
    let mut w = BufWriter::new(file);

    w.write_all(&[137, 80, 78, 71, 13, 10, 26, 10]).unwrap();

    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&(width as u32).to_be_bytes());
    ihdr.extend_from_slice(&(height as u32).to_be_bytes());
    ihdr.push(8);
    ihdr.push(2); // RGB
    ihdr.push(0);
    ihdr.push(0);
    ihdr.push(0);
    write_chunk(&mut w, b"IHDR", &ihdr);

    let row_len = width * 3;
    let mut raw = Vec::with_capacity(height * (row_len + 1));
    for y in 0..height {
        raw.push(0);
        raw.extend_from_slice(&rgb[y * row_len..(y + 1) * row_len]);
    }

    let mut zlib = Vec::with_capacity(raw.len() + (raw.len() / 65535 + 1) * 5 + 6);
    zlib.push(0x78);
    zlib.push(0x01);
    let mut offset = 0;
    while offset < raw.len() {
        let remaining = raw.len() - offset;
        let block_len = remaining.min(65535);
        let is_last = if offset + block_len >= raw.len() { 1u8 } else { 0u8 };
        zlib.push(is_last);
        let len16 = block_len as u16;
        let nlen16 = !len16;
        zlib.extend_from_slice(&len16.to_le_bytes());
        zlib.extend_from_slice(&nlen16.to_le_bytes());
        zlib.extend_from_slice(&raw[offset..offset + block_len]);
        offset += block_len;
    }
    zlib.extend_from_slice(&adler32(&raw).to_be_bytes());

    write_chunk(&mut w, b"IDAT", &zlib);
    write_chunk(&mut w, b"IEND", &[]);
    w.flush().unwrap();
}

// ─── Seamless Tileable Procedural Noise & Math Helpers ───

#[inline]
fn hash2(x: i32, y: i32, seed: u32) -> f32 {
    let mut h = (x.wrapping_mul(374761393) as u32)
        .wrapping_add((y.wrapping_mul(668265263)) as u32)
        .wrapping_add(seed.wrapping_mul(1442695041));
    h = (h ^ (h >> 13)).wrapping_mul(1274126177);
    h ^= h >> 16;
    (h as f32) / (u32::MAX as f32)
}

#[inline]
fn fade(t: f32) -> f32 {
    t * t * t * (t * (t * 6.0 - 15.0) + 10.0)
}

#[inline]
fn lerp(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}

#[inline]
fn clamp01(v: f32) -> f32 {
    v.clamp(0.0, 1.0)
}

#[inline]
fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    let t = clamp01((x - edge0) / (edge1 - edge0));
    t * t * (3.0 - 2.0 * t)
}

fn tile_noise(u: f32, v: f32, period: i32, seed: u32) -> f32 {
    let x = u * period as f32;
    let y = v * period as f32;
    let xi = x.floor() as i32;
    let yi = y.floor() as i32;
    let xf = fade(x - x.floor());
    let yf = fade(y - y.floor());

    let x0 = xi.rem_euclid(period);
    let y0 = yi.rem_euclid(period);
    let x1 = (x0 + 1).rem_euclid(period);
    let y1 = (y0 + 1).rem_euclid(period);

    let a = hash2(x0, y0, seed);
    let b = hash2(x1, y0, seed);
    let c = hash2(x0, y1, seed);
    let d = hash2(x1, y1, seed);

    lerp(lerp(a, b, xf), lerp(c, d, xf), yf)
}

fn fbm(u: f32, v: f32, base_period: i32, octaves: usize, seed: u32) -> f32 {
    let mut sum = 0.0;
    let mut amp = 0.5;
    let mut norm = 0.0;
    let mut p = base_period;
    for i in 0..octaves {
        sum += amp * tile_noise(u, v, p, seed + i as u32 * 97);
        norm += amp;
        amp *= 0.5;
        p *= 2;
    }
    sum / norm
}

fn tile_voronoi_edge(u: f32, v: f32, cells: i32, seed: u32) -> f32 {
    let x = u * cells as f32;
    let y = v * cells as f32;
    let xi = x.floor() as i32;
    let yi = y.floor() as i32;

    let mut d1 = 10.0f32;
    let mut d2 = 10.0f32;

    for dy in -1..=1 {
        for dx in -1..=1 {
            let cx = (xi + dx).rem_euclid(cells);
            let cy = (yi + dy).rem_euclid(cells);
            let px = (xi + dx) as f32 + 0.15 + 0.7 * hash2(cx, cy, seed);
            let py = (yi + dy) as f32 + 0.15 + 0.7 * hash2(cx, cy, seed + 53);
            let dist = ((x - px).powi(2) + (y - py).powi(2)).sqrt();
            if dist < d1 {
                d2 = d1;
                d1 = dist;
            } else if dist < d2 {
                d2 = dist;
            }
        }
    }
    d2 - d1
}

fn height_to_normal(height: &[f32], size: usize, strength: f32) -> Vec<u8> {
    let mut out = vec![0u8; size * size * 3];
    for y in 0..size {
        let ym = (y + size - 1) % size;
        let yp = (y + 1) % size;
        for x in 0..size {
            let xm = (x + size - 1) % size;
            let xp = (x + 1) % size;

            let tl = height[ym * size + xm];
            let t  = height[ym * size + x];
            let tr = height[ym * size + xp];
            let l  = height[y * size + xm];
            let r  = height[y * size + xp];
            let bl = height[yp * size + xm];
            let b  = height[yp * size + x];
            let br = height[yp * size + xp];

            let dx = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl);
            let dy = (bl + 2.0 * b + br) - (tl + 2.0 * t + tr);

            let nx = -dx * strength;
            let ny = dy * strength;
            let nz = 1.0f32;
            let inv_len = 1.0 / (nx * nx + ny * ny + nz * nz).sqrt();

            let idx = (y * size + x) * 3;
            out[idx]     = (clamp01(nx * inv_len * 0.5 + 0.5) * 255.0) as u8;
            out[idx + 1] = (clamp01(ny * inv_len * 0.5 + 0.5) * 255.0) as u8;
            out[idx + 2] = (clamp01(nz * inv_len * 0.5 + 0.5) * 255.0) as u8;
        }
    }
    out
}

fn height_to_ao(height: &[f32], size: usize, radius: isize, contrast: f32) -> Vec<u8> {
    let mut out = vec![0u8; size * size * 3];
    let step = if size >= 1024 { 2 } else { 1 };
    for y in 0..size {
        for x in 0..size {
            let h = height[y * size + x];
            let mut occ = 0.0f32;
            let mut count = 0.0f32;
            let mut dy = -radius;
            while dy <= radius {
                let mut dx = -radius;
                while dx <= radius {
                    if dx != 0 || dy != 0 {
                        let sx = (x as isize + dx).rem_euclid(size as isize) as usize;
                        let sy = (y as isize + dy).rem_euclid(size as isize) as usize;
                        let sh = height[sy * size + sx];
                        if sh > h {
                            occ += (sh - h) * contrast;
                        }
                        count += 1.0;
                    }
                    dx += step;
                }
                dy += step;
            }
            let ao = clamp01(1.0 - (occ / count) * 4.2);
            let v = (ao * 255.0) as u8;
            let idx = (y * size + x) * 3;
            out[idx] = v;
            out[idx + 1] = v;
            out[idx + 2] = v;
        }
    }
    out
}

fn gray_to_rgb(vals: &[f32]) -> Vec<u8> {
    let mut out = vec![0u8; vals.len() * 3];
    for (i, &v) in vals.iter().enumerate() {
        let b = (clamp01(v) * 255.0) as u8;
        out[i * 3] = b;
        out[i * 3 + 1] = b;
        out[i * 3 + 2] = b;
    }
    out
}

fn write_pbr_set(
    dir: &Path,
    name: &str,
    size: usize,
    albedo: &[u8],
    height: &[f32],
    roughness: &[f32],
    metallic: &[f32],
    normal_strength: f32,
) {
    let sub = dir.join(name);
    fs::create_dir_all(&sub).unwrap();
    let normal = height_to_normal(height, size, normal_strength);
    let ao = height_to_ao(height, size, 4, 2.2);
    save_png_rgb(&sub.join("albedo.png"), size, size, albedo);
    save_png_rgb(&sub.join("normal.png"), size, size, &normal);
    save_png_rgb(&sub.join("roughness.png"), size, size, &gray_to_rgb(roughness));
    save_png_rgb(&sub.join("metallic.png"), size, size, &gray_to_rgb(metallic));
    save_png_rgb(&sub.join("ao.png"), size, size, &ao);
    println!("  ✓ Baked PBR set: {:<15} ({}x{} x 5 maps)", name, size, size);
}

// ─── Material 1: Poured Industrial Warehouse Concrete (1024px) ───

fn bake_concrete(out_dir: &Path) {
    let s = SIZE;
    let mut albedo = vec![0u8; s * s * 3];
    let mut height = vec![0.0f32; s * s];
    let mut roughness = vec![0.0f32; s * s];
    let metallic = vec![0.0f32; s * s];

    for y in 0..s {
        let v = y as f32 / s as f32;
        for x in 0..s {
            let u = x as f32 / s as f32;
            let i = y * s + x;

            let macro_n = fbm(u, v, 3, 5, 11);
            let mid_n   = fbm(u, v, 10, 4, 23);
            let grit    = fbm(u, v, 40, 4, 29);
            let stain   = fbm(u, v, 2, 4, 73);

            // Subtle realistic concrete saw-cut expansion joints (1 large slab per tile)
            let jx = u.min(1.0 - u);
            let jy = v.min(1.0 - v);
            let joint_w = 0.0045 + (mid_n - 0.5) * 0.002;
            let joint = smoothstep(0.0, joint_w, jx.min(jy));

            // Organic sparse hairline fractures (only in stressed patches)
            let warp_u = (u + (macro_n - 0.5) * 0.12 + (mid_n - 0.5) * 0.03).rem_euclid(1.0);
            let warp_v = (v + (stain - 0.5) * 0.12 + (grit - 0.5) * 0.02).rem_euclid(1.0);
            let vor = tile_voronoi_edge(warp_u, warp_v, 3, 101);
            let crack_zone = smoothstep(0.56, 0.72, stain);
            let raw_crack = smoothstep(0.002, 0.011, vor);
            let crack = lerp(1.0, raw_crack, crack_zone);

            // Fine organic concrete aggregate micro-grain (no polka-dot dimples!)
            let fine_agg = fbm(u, v, 88, 3, 89);
            let trowel = fbm((u * 1.0).rem_euclid(1.0), (v * 3.0).rem_euclid(1.0), 6, 3, 137);

            let h = clamp01(
                0.56
                    + (macro_n - 0.5) * 0.14
                    + (mid_n - 0.5) * 0.11
                    + (grit - 0.5) * 0.10
                    + (fine_agg - 0.5) * 0.08
                    + (trowel - 0.5) * 0.05
            ) * (0.70 + 0.30 * joint) * (0.64 + 0.36 * crack);
            height[i] = h;

            // Gritty warm-slate industrial warehouse concrete (matches concept art tone!)
            let oil_stain = smoothstep(0.55, 0.80, stain);
            let dust = smoothstep(0.58, 0.82, macro_n);
            let base = 0.23 + macro_n * 0.10 + (mid_n - 0.5) * 0.07 + (grit - 0.5) * 0.055
                - oil_stain * 0.085 + dust * 0.045;
            let cavity = (0.58 + 0.42 * joint) * (0.62 + 0.38 * crack);

            let r = clamp01((base * 1.03 - oil_stain * 0.015) * cavity);
            let g = clamp01((base * 1.01 - oil_stain * 0.012) * cavity);
            let b = clamp01((base * 0.95 - oil_stain * 0.005) * cavity);

            albedo[i * 3]     = (r * 255.0) as u8;
            albedo[i * 3 + 1] = (g * 255.0) as u8;
            albedo[i * 3 + 2] = (b * 255.0) as u8;

            // Rich roughness contrast: smoother oil-worn sheen vs chalky dust & grit
            let rough = clamp01(
                0.72 + (grit - 0.5) * 0.24 + dust * 0.14 - oil_stain * 0.30 + (1.0 - crack) * 0.22
            );
            roughness[i] = rough;
        }
    }

    write_pbr_set(out_dir, "concrete", s, &albedo, &height, &roughness, &metallic, 3.6);
}

// ─── Material 2: Corrugated Galvanized & Rusted Steel Wall (1024px) ───

fn bake_corrugated(out_dir: &Path) {
    let s = SIZE;
    let mut albedo = vec![0u8; s * s * 3];
    let mut height = vec![0.0f32; s * s];
    let mut roughness = vec![0.0f32; s * s];
    let mut metallic = vec![0.0f32; s * s];

    for y in 0..s {
        let v = y as f32 / s as f32;
        for x in 0..s {
            let u = x as f32 / s as f32;
            let i = y * s + x;

            let rib = 0.5 + 0.5 * (u * 18.0 * std::f32::consts::TAU).sin();
            let seam_y = if ((v * 2.0).fract() - 0.5).abs() < 0.008 { 0.35 } else { 1.0 };

            let grime = fbm(u, v, 6, 4, 211);
            let streak = fbm(u, (v * 0.25).fract(), 12, 4, 277);
            let rust_noise = fbm(u, (v * 0.5).fract(), 5, 5, 307);
            let rust_mask = smoothstep(0.47, 0.63, rust_noise * 0.72 + streak * 0.28 + (1.0 - rib) * 0.09);
            let grain = fbm(u, v, 48, 3, 401);

            height[i] = clamp01((0.15 + rib * 0.72) * seam_y + rust_mask * (grain - 0.5) * 0.14);

            let steel_v = 0.26 + grime * 0.11 + (grain - 0.5) * 0.05;
            let sr = steel_v * 0.94;
            let sg = steel_v * 0.99;
            let sb = steel_v * 1.06;

            let rr = 0.31 + grain * 0.14;
            let rg = 0.13 + grain * 0.06;
            let rb = 0.06 + grain * 0.03;

            albedo[i * 3]     = (clamp01(lerp(sr, rr, rust_mask) * seam_y) * 255.0) as u8;
            albedo[i * 3 + 1] = (clamp01(lerp(sg, rg, rust_mask) * seam_y) * 255.0) as u8;
            albedo[i * 3 + 2] = (clamp01(lerp(sb, rb, rust_mask) * seam_y) * 255.0) as u8;

            metallic[i] = lerp(0.84, 0.06, rust_mask);
            roughness[i] = lerp(0.38 + grime * 0.22, 0.89 + (grain - 0.5) * 0.08, rust_mask);
        }
    }

    write_pbr_set(out_dir, "corrugated", s, &albedo, &height, &roughness, &metallic, 4.4);
}

// ─── Material 3: Weathered Industrial Wood Crate Planks (1024px) ───

fn bake_wood(out_dir: &Path) {
    let s = SIZE;
    let mut albedo = vec![0u8; s * s * 3];
    let mut height = vec![0.0f32; s * s];
    let mut roughness = vec![0.0f32; s * s];
    let metallic = vec![0.0f32; s * s];

    for y in 0..s {
        let v = y as f32 / s as f32;
        for x in 0..s {
            let u = x as f32 / s as f32;
            let i = y * s + x;

            let plank_id = (v * 6.0).floor() as i32;
            let plank_v = (v * 6.0).fract();
            let gap = smoothstep(0.0, 0.038, plank_v.min(1.0 - plank_v));

            let offset_u = (u + hash2(plank_id, 7, 501)).rem_euclid(1.0);
            let grain_low = fbm(offset_u, v, 4, 4, 521);
            let fibers = fbm((offset_u * 2.0).fract(), (v * 14.0).fract(), 8, 4, 563);
            let ring = 0.5 + 0.5 * ((v * 34.0 + grain_low * 6.5).sin());
            let tint = 0.78 + 0.34 * hash2(plank_id, 19, 601);
            let grime = fbm(u, v, 4, 3, 643);

            height[i] = clamp01((0.46 + ring * 0.20 + fibers * 0.20) * (0.18 + 0.82 * gap));

            let damp = 1.0 - smoothstep(0.55, 0.85, grime) * 0.24;
            let r = clamp01((0.36 * tint + ring * 0.085 - (1.0 - fibers) * 0.06) * damp * (0.32 + 0.68 * gap));
            let g = clamp01((0.25 * tint + ring * 0.055 - (1.0 - fibers) * 0.045) * damp * (0.32 + 0.68 * gap));
            let b = clamp01((0.14 * tint + ring * 0.03 - (1.0 - fibers) * 0.03) * damp * (0.32 + 0.68 * gap));

            albedo[i * 3]     = (r * 255.0) as u8;
            albedo[i * 3 + 1] = (g * 255.0) as u8;
            albedo[i * 3 + 2] = (b * 255.0) as u8;

            roughness[i] = clamp01(0.74 + (1.0 - ring) * 0.16 + (1.0 - gap) * 0.14);
        }
    }

    write_pbr_set(out_dir, "wood", s, &albedo, &height, &roughness, &metallic, 3.4);
}

// ─── Material 4: Painted & Chipped Industrial Pipe / Barrel Steel (1024px) ───

fn bake_rust_metal(out_dir: &Path) {
    let s = SIZE;
    let mut albedo = vec![0u8; s * s * 3];
    let mut height = vec![0.0f32; s * s];
    let mut roughness = vec![0.0f32; s * s];
    let mut metallic = vec![0.0f32; s * s];

    for y in 0..s {
        let v = y as f32 / s as f32;
        for x in 0..s {
            let u = x as f32 / s as f32;
            let i = y * s + x;

            let n1 = fbm(u, v, 5, 5, 701);
            let n2 = fbm(u, v, 24, 4, 733);
            let scratch = fbm((u * 4.0).fract(), v, 16, 3, 769);
            let chip = smoothstep(0.48, 0.58, n1 + (scratch - 0.5) * 0.12);

            height[i] = clamp01(0.66 - chip * 0.24 + (n2 - 0.5) * 0.18);

            let pr = 0.15 + n2 * 0.05;
            let pg = 0.19 + n2 * 0.05;
            let pb = 0.21 + n2 * 0.05;

            let rr = 0.34 + n2 * 0.14;
            let rg = 0.14 + n2 * 0.06;
            let rb = 0.06 + n2 * 0.03;

            albedo[i * 3]     = (clamp01(lerp(pr, rr, chip)) * 255.0) as u8;
            albedo[i * 3 + 1] = (clamp01(lerp(pg, rg, chip)) * 255.0) as u8;
            albedo[i * 3 + 2] = (clamp01(lerp(pb, rb, chip)) * 255.0) as u8;

            metallic[i] = lerp(0.68, 0.14, chip);
            roughness[i] = lerp(0.40 + n2 * 0.20, 0.88, chip);
        }
    }

    write_pbr_set(out_dir, "rust_metal", s, &albedo, &height, &roughness, &metallic, 3.2);
}

// ─── Material 5: Water Capillary Normal & Organic Feathered Puddle Mask ───

fn bake_water_assets(out_dir: &Path) {
    let s = 512usize;
    let mut height = vec![0.0f32; s * s];
    let mut mask_rgb = vec![0u8; s * s * 3];

    for y in 0..s {
        let v = y as f32 / s as f32;
        for x in 0..s {
            let u = x as f32 / s as f32;
            let i = y * s + x;

            let w1 = fbm(u, v, 6, 4, 907);
            let w2 = fbm((u + 0.31).rem_euclid(1.0), (v + 0.67).rem_euclid(1.0), 12, 3, 941);
            let sin_rip = 0.5 + 0.5 * ((u * 4.0 + v * 3.0) * std::f32::consts::TAU + w1 * 3.0).sin();
            height[i] = clamp01(w1 * 0.55 + w2 * 0.30 + sin_rip * 0.15);

            // Organic noise-feathered radial alpha mask so puddles blend naturally into wet concrete
            let dx = (u - 0.5) * 2.0;
            let dy = (v - 0.5) * 2.0;
            let r = (dx * dx + dy * dy).sqrt();
            let edge_noise = (fbm(u, v, 4, 4, 977) - 0.5) * 0.42
                + (fbm(u, v, 10, 3, 991) - 0.5) * 0.16;
            let m = 1.0 - smoothstep(0.42, 0.88, r + edge_noise);
            let b = (clamp01(m) * 255.0) as u8;
            mask_rgb[i * 3] = b;
            mask_rgb[i * 3 + 1] = b;
            mask_rgb[i * 3 + 2] = b;
        }
    }

    let normal = height_to_normal(&height, s, 2.4);
    let sub = out_dir.join("water");
    fs::create_dir_all(&sub).unwrap();
    save_png_rgb(&sub.join("normal.png"), s, s, &normal);
    save_png_rgb(&sub.join("puddle_mask.png"), s, s, &mask_rgb);
    println!("  ✓ Baked water ripple normal + organic puddle alpha mask ({}x{})", s, s);
}

fn main() {
    let args: Vec<String> = env::args().collect();
    let out_dir = args.get(1).map(String::as_str).unwrap_or("public/textures");
    let out_path = Path::new(out_dir);
    fs::create_dir_all(out_path).unwrap();

    println!("Rust PBR Texture Baker — generating 1024px tileable maps into {} ...", out_dir);
    bake_concrete(out_path);
    bake_corrugated(out_path);
    bake_wood(out_path);
    bake_rust_metal(out_path);
    bake_water_assets(out_path);
    println!("Done!");
}
