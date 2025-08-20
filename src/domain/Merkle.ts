/**
 * Merkle Tree implementation for transaction integrity
 * Provides efficient verification of transaction inclusion in blocks
 */

import { sha256, hexToBuffer, bufferToHex, hashPair } from './Crypto';
import { Transaction } from './Types';

/**
 * Compute Merkle root from array of transaction IDs
 * Uses the standard odd-node duplication rule for tree construction
 */
export function computeMerkleRoot(transactionIds: string[]): string {
  // Handle empty transaction list
  if (transactionIds.length === 0) {
    return sha256(''); // Empty root
  }
  
  // Handle single transaction
  if (transactionIds.length === 1) {
    return transactionIds[0];
  }
  
  // Convert transaction IDs to buffers for hashing
  let level = transactionIds.map(id => hexToBuffer(id));
  
  // Build tree level by level until we reach the root
  while (level.length > 1) {
    // If odd number of nodes, duplicate the last one
    if (level.length % 2 === 1) {
      level.push(level[level.length - 1]);
    }
    
    const nextLevel: Buffer[] = [];
    
    // Hash pairs of nodes to create next level
    for (let i = 0; i < level.length; i += 2) {
      const leftChild = level[i];
      const rightChild = level[i + 1];
      const parentHash = hashPair(leftChild, rightChild);
      nextLevel.push(parentHash);
    }
    
    level = nextLevel;
  }
  
  // Return the root hash as hex string
  return bufferToHex(level[0]);
}

/**
 * Compute Merkle root from array of transactions
 * Convenience function that extracts IDs and computes root
 */
export function computeMerkleRootFromTransactions(transactions: Transaction[]): string {
  const transactionIds = transactions.map(tx => tx.id);
  return computeMerkleRoot(transactionIds);
}

/**
 * Generate Merkle proof for a specific transaction
 * Returns the path of hashes needed to verify inclusion
 */
export interface MerkleProof {
  transactionId: string;
  merkleRoot: string;
  proof: {
    hash: string;
    position: 'left' | 'right';
  }[];
}

export function generateMerkleProof(
  transactionIds: string[], 
  targetTxId: string
): MerkleProof | null {
  const targetIndex = transactionIds.indexOf(targetTxId);
  
  if (targetIndex === -1) {
    return null; // Transaction not found
  }
  
  const proof: { hash: string; position: 'left' | 'right' }[] = [];
  let level = transactionIds.map(id => hexToBuffer(id));
  let currentIndex = targetIndex;
  
  // Build proof by traversing tree levels
  while (level.length > 1) {
    // Handle odd number of nodes
    if (level.length % 2 === 1) {
      level.push(level[level.length - 1]);
    }
    
    // Find sibling node
    const isRightNode = currentIndex % 2 === 1;
    const siblingIndex = isRightNode ? currentIndex - 1 : currentIndex + 1;
    
    if (siblingIndex < level.length) {
      proof.push({
        hash: bufferToHex(level[siblingIndex]),
        position: isRightNode ? 'left' : 'right'
      });
    }
    
    // Move to next level
    const nextLevel: Buffer[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const parentHash = hashPair(level[i], level[i + 1]);
      nextLevel.push(parentHash);
    }
    
    level = nextLevel;
    currentIndex = Math.floor(currentIndex / 2);
  }
  
  return {
    transactionId: targetTxId,
    merkleRoot: bufferToHex(level[0]),
    proof
  };
}

/**
 * Verify a Merkle proof
 * Returns true if the proof demonstrates the transaction is in the tree
 */
export function verifyMerkleProof(proof: MerkleProof): boolean {
  let currentHash = hexToBuffer(proof.transactionId);
  
  // Apply each step of the proof
  for (const step of proof.proof) {
    const siblingHash = hexToBuffer(step.hash);
    
    if (step.position === 'left') {
      // Sibling is left child, current is right
      currentHash = hashPair(siblingHash, currentHash);
    } else {
      // Current is left child, sibling is right
      currentHash = hashPair(currentHash, siblingHash);
    }
  }
  
  // Final hash should match the merkle root
  return bufferToHex(currentHash) === proof.merkleRoot;
}

/**
 * Advanced Merkle Tree class for transaction management
 */
export class MerkleTree {
  private transactionIds: string[];
  private root: string;

  constructor(transactions: Transaction[]) {
    this.transactionIds = transactions.map(tx => tx.id);
    this.root = computeMerkleRoot(this.transactionIds);
  }

  /**
   * Get the Merkle root
   */
  getRoot(): string {
    return this.root;
  }

  /**
   * Get all transaction IDs
   */
  getTransactionIds(): string[] {
    return [...this.transactionIds];
  }

  /**
   * Check if a transaction is included in the tree
   */
  includes(transactionId: string): boolean {
    return this.transactionIds.includes(transactionId);
  }

  /**
   * Generate proof of inclusion for a transaction
   */
  generateProof(transactionId: string): MerkleProof | null {
    return generateMerkleProof(this.transactionIds, transactionId);
  }

  /**
   * Verify a proof against this tree's root
   */
  verifyProof(proof: MerkleProof): boolean {
    return proof.merkleRoot === this.root && verifyMerkleProof(proof);
  }

  /**
   * Get tree statistics
   */
  getStats(): {
    transactionCount: number;
    treeDepth: number;
    root: string;
  } {
    const depth = this.transactionIds.length > 0 ? 
      Math.ceil(Math.log2(this.transactionIds.length)) : 0;
    
    return {
      transactionCount: this.transactionIds.length,
      treeDepth: depth,
      root: this.root
    };
  }

  /**
   * Validate that the tree root matches the computed root
   */
  isValid(): boolean {
    const computedRoot = computeMerkleRoot(this.transactionIds);
    return this.root === computedRoot;
  }
}

/**
 * Utility functions for transaction verification
 */

/**
 * Create a Merkle tree from a block's transactions
 */
export function createMerkleTreeFromBlock(transactions: Transaction[]): MerkleTree {
  return new MerkleTree(transactions);
}

/**
 * Verify transaction inclusion in a block without rebuilding the tree
 */
export function verifyTransactionInclusion(
  transactionId: string,
  merkleRoot: string,
  transactions: Transaction[]
): boolean {
  const tree = new MerkleTree(transactions);
  return tree.getRoot() === merkleRoot && tree.includes(transactionId);
}

/**
 * Batch verify multiple transactions in a block
 */
export function batchVerifyTransactions(
  transactionIds: string[],
  merkleRoot: string,
  transactions: Transaction[]
): { valid: boolean; missingTransactions: string[] } {
  const tree = new MerkleTree(transactions);
  
  if (tree.getRoot() !== merkleRoot) {
    return { valid: false, missingTransactions: transactionIds };
  }
  
  const missingTransactions = transactionIds.filter(id => !tree.includes(id));
  
  return {
    valid: missingTransactions.length === 0,
    missingTransactions
  };
}

/**
 * Generate multiple proofs efficiently
 */
export function generateMultipleProofs(
  transactionIds: string[],
  transactions: Transaction[]
): Map<string, MerkleProof | null> {
  const tree = new MerkleTree(transactions);
  const proofs = new Map<string, MerkleProof | null>();
  
  for (const txId of transactionIds) {
    proofs.set(txId, tree.generateProof(txId));
  }
  
  return proofs;
}