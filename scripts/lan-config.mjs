import os from 'node:os';

const virtualAdapterPattern = /docker|wsl|hyper[\s-]?v|vethernet|virtualbox|vmware|vmnet|host[\s-]?only|loopback|default switch|\bvbox\b|\bveth\b|\bvirbr\b|podman|\blxc\b|tailscale|zerotier|wireguard|openvpn|\bvpn\b|anyconnect|fortinet|globalprotect|\btun\b|\btap\b/i;

export function isPrivateIPv4(address) {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(address)) return false;
  const octets = address.split('.').map(Number);
  if (octets.some((octet) => octet < 0 || octet > 255)) return false;
  const [first, second] = octets;
  return first === 10
    || (first === 172 && second >= 16 && second <= 31)
    || (first === 192 && second === 168);
}

function adapterPriority(name) {
  if (/wi-?fi|wlan|wireless/i.test(name)) return 3;
  if (/ethernet/i.test(name)) return 2;
  return 1;
}

export function resolveLanIPv4({
  interfaces = os.networkInterfaces(),
  manualAddress,
  platform = process.platform,
  release = os.release(),
  env = process.env,
  physicalInterfaceNames,
} = {}) {
  if (platform === 'linux' && (env.WSL_DISTRO_NAME || release.toLowerCase().includes('microsoft'))) {
    throw new Error('LAN mode must run from Windows PowerShell or a regular host terminal, not inside WSL.');
  }

  const candidates = Object.entries(interfaces)
    .filter(([name]) => physicalInterfaceNames
      ? physicalInterfaceNames.has(name)
      : !virtualAdapterPattern.test(name))
    .flatMap(([name, addresses]) => (addresses ?? [])
      .filter((entry) => (entry.family === 'IPv4' || entry.family === 4)
        && !entry.internal
        && !entry.address.startsWith('169.254.')
        && isPrivateIPv4(entry.address))
      .map((entry) => ({ name, address: entry.address, priority: adapterPriority(name) })))
    .filter((candidate, index, list) => list.findIndex((other) => other.address === candidate.address) === index)
    .sort((left, right) => right.priority - left.priority);

  if (manualAddress) {
    if (!isPrivateIPv4(manualAddress)) {
      throw new Error(`The supplied address is not a private IPv4 address: ${manualAddress}`);
    }
    const manualCandidate = candidates.find((candidate) => candidate.address === manualAddress);
    if (!manualCandidate) {
      throw new Error(`The supplied address is not assigned to a non-virtual network adapter: ${manualAddress}`);
    }
    return manualCandidate.address;
  }

  if (candidates.length === 0) {
    throw new Error('No private IPv4 address was found on a physical Wi-Fi or Ethernet adapter. Connect to Wi-Fi or pass --ip with a local adapter address.');
  }
  return candidates[0].address;
}
