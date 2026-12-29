import test from 'node:test';
import assert from 'node:assert/strict';
import { isPrivateIPv4, resolveLanIPv4 } from './lan-config.mjs';

test('accepts only valid RFC1918 IPv4 addresses', () => {
  assert.equal(isPrivateIPv4('192.168.1.20'), true);
  assert.equal(isPrivateIPv4('10.0.0.8'), true);
  assert.equal(isPrivateIPv4('172.31.2.5'), true);
  assert.equal(isPrivateIPv4('172.32.2.5'), false);
  assert.equal(isPrivateIPv4('127.0.0.1'), false);
  assert.equal(isPrivateIPv4('169.254.1.2'), false);
  assert.equal(isPrivateIPv4('192.168.1.300'), false);
  assert.equal(isPrivateIPv4('203.0.113.8'), false);
});

test('prefers Wi-Fi and ignores loopback, Docker, WSL, and virtual adapters', () => {
  const address = resolveLanIPv4({
    interfaces: {
      'Loopback Pseudo-Interface 1': [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
      'vEthernet (WSL)': [{ family: 'IPv4', address: '172.20.0.1', internal: false }],
      'DockerNAT': [{ family: 'IPv4', address: '192.168.65.1', internal: false }],
      Ethernet: [{ family: 'IPv4', address: '10.0.0.12', internal: false }],
      'Wi-Fi': [{ family: 'IPv4', address: '192.168.1.12', internal: false }],
    },
    platform: 'win32',
  });
  assert.equal(address, '192.168.1.12');
});

test('allows an explicit address from a non-virtual local adapter', () => {
  const address = resolveLanIPv4({
    interfaces: { Ethernet: [{ family: 4, address: '10.1.2.3', internal: false }] },
    manualAddress: '10.1.2.3',
    platform: 'win32',
  });
  assert.equal(address, '10.1.2.3');
});

test('uses the Windows physical-adapter list when it is available', () => {
  const address = resolveLanIPv4({
    interfaces: {
      'Ethernet 1': [{ family: 'IPv4', address: '10.1.2.3', internal: false }],
      'Ethernet 2': [{ family: 'IPv4', address: '192.168.65.2', internal: false }],
    },
    physicalInterfaceNames: new Set(['Ethernet 1']),
    platform: 'win32',
  });
  assert.equal(address, '10.1.2.3');
});

test('rejects invalid and unassigned manual addresses', () => {
  const interfaces = { Ethernet: [{ family: 'IPv4', address: '10.1.2.3', internal: false }] };
  assert.throws(() => resolveLanIPv4({ interfaces, manualAddress: '8.8.8.8' }), /not a private IPv4/);
  assert.throws(() => resolveLanIPv4({ interfaces, manualAddress: '10.1.2.4' }), /not assigned/);
});

test('refuses automatic WSL address selection', () => {
  assert.throws(() => resolveLanIPv4({
    interfaces: { eth0: [{ family: 'IPv4', address: '172.20.1.2', internal: false }] },
    platform: 'linux',
    release: '6.6.87.2-microsoft-standard-WSL2',
  }), /not inside WSL/);
});
