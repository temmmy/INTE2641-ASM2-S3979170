/**
 * Cryptographic utilities for hashing and serialization
 */

import { createHash } from 'crypto';
import { BlockHeader, Transaction } from './Types';

/**
 * Compute SHA-256 hash of input data
 */
export function sha256(data: string | Buffer): string {
  const hash = createHash('sha256');
  hash.update(data);
  return hash.digest('hex');
}

/**
 * Convert hex string to Buffer
 */
export function hexToBuffer(hex: string): Buffer {
  return Buffer.from(hex, 'hex');
}

/**
 * Convert Buffer to hex string
 */
export function bufferToHex(buffer: Buffer): string {
  return buffer.toString('hex');
}

/**
 * Hash a pair of buffers (for Merkle tree construction)
 */
export function hashPair(left: Buffer, right: Buffer): Buffer {
  const combined = Buffer.concat([left, right]);
  return hexToBuffer(sha256(combined));
}

/**
 * Deterministic serialization for transactions
 * Ensures stable ordering of fields for consistent hashing
 */
export function serializeTransaction(tx: Transaction): string {
  // Create deterministic representation
  const serialized = {
    inputs: tx.inputs.map(input => ({
      txId: input.txId,
      index: input.index
    })).sort((a, b) => a.txId.localeCompare(b.txId) || a.index - b.index),
    outputs: tx.outputs.map(output => ({
      address: output.address,
      amount: output.amount
    })),
    timestamp: tx.timestamp
  };
  
  return JSON.stringify(serialized);
}

/**
 * Deterministic serialization for block headers
 * Critical for consistent block hash computation
 */
export function serializeBlockHeader(header: BlockHeader): string {
  // Ensure consistent field ordering
  const serialized = {
    index: header.index,
    timestamp: header.timestamp,
    prevHash: header.prevHash,
    merkleRoot: header.merkleRoot,
    difficulty: header.difficulty,
    nonce: header.nonce
  };
  
  return JSON.stringify(serialized);
}

/**
 * Compute transaction ID (hash of serialized transaction)
 */
export function computeTransactionId(tx: Omit<Transaction, 'id'>): string {
  const serialized = serializeTransaction({ ...tx, id: '' });
  return sha256(serialized);
}

/**
 * Compute block hash from header
 * This is the critical function that links blocks together
 */
export function computeBlockHash(header: BlockHeader): string {
  const serialized = serializeBlockHeader(header);
  return sha256(serialized);
}

/**
 * Verify if a hash meets the PoW difficulty requirement
 * Difficulty = number of leading zero bits required
 */
export function verifyProofOfWork(hash: string, difficulty: number): boolean {
  const requiredPrefix = '0'.repeat(difficulty);
  return hash.startsWith(requiredPrefix);
}

/**
 * Generate a simple address from a string (for demo purposes)
 * In a real blockchain, this would be derived from public keys
 */
export function generateAddress(identifier: string): string {
  return sha256(identifier).substring(0, 40); // 40 character address
}