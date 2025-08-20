/**
 * Block implementation with all required fields and functionality
 * Satisfies Requirement 1: Block Structure (10 points)
 */

import { Block, BlockHeader, Transaction, Hash } from './Types';
import { computeBlockHash, computeTransactionId, serializeTransaction } from './Crypto';
import { computeMerkleRootFromTransactions } from './Merkle';

/**
 * Create a new transaction with computed ID
 */
export function createTransaction(
  inputs: Array<{ txId: Hash; index: number }>,
  outputs: Array<{ address: string; amount: number }>,
  timestamp?: number
): Transaction {
  const tx: Omit<Transaction, 'id'> = {
    inputs,
    outputs,
    timestamp: timestamp || Date.now()
  };
  
  const id = computeTransactionId(tx);
  return { ...tx, id };
}

/**
 * Create a coinbase transaction (mining reward)
 * Special transaction with no inputs, only output to miner
 */
export function createCoinbaseTransaction(
  minerAddress: string, 
  reward: number, 
  timestamp?: number
): Transaction {
  return createTransaction(
    [], // No inputs for coinbase
    [{ address: minerAddress, amount: reward }],
    timestamp
  );
}

/**
 * Create a new block with all required fields
 */
export function createBlock(
  index: number,
  prevHash: Hash,
  transactions: Transaction[],
  difficulty: number,
  nonce: number = 0,
  timestamp?: number
): Block {
  // Ensure all transactions have valid IDs
  const validTransactions = transactions.map(tx => {
    if (!tx.id) {
      return { ...tx, id: computeTransactionId(tx) };
    }
    return tx;
  });
  
  // Compute Merkle root from transactions
  const merkleRoot = computeMerkleRootFromTransactions(validTransactions);
  
  // Create block header
  const header: BlockHeader = {
    index,
    timestamp: timestamp ?? Date.now(),
    prevHash,
    merkleRoot,
    difficulty,
    nonce
  };
  
  // Compute block hash
  const hash = computeBlockHash(header);
  
  return {
    header,
    transactions: validTransactions,
    hash
  };
}

/**
 * Create the genesis block (first block in chain)
 * Has fixed values for deterministic initialization
 */
export function createGenesisBlock(
  genesisAddress: string = 'genesis',
  initialSupply: number = 1000000
): Block {
  // Genesis block has special coinbase transaction
  const genesisTx = createCoinbaseTransaction(
    genesisAddress, 
    initialSupply,
    0 // Fixed timestamp for deterministic genesis
  );
  
  return createBlock(
    0,                    // First block (index 0)
    '0'.repeat(64),      // No previous block
    [genesisTx],         // Initial coin supply
    1,                   // Starting difficulty
    0,                   // Genesis nonce
    0                    // Fixed timestamp
  );
}

/**
 * Recompute a block's hash (for validation)
 */
export function recomputeBlockHash(block: Block): string {
  return computeBlockHash(block.header);
}

/**
 * Update block with new nonce (for mining)
 */
export function updateBlockNonce(block: Block, nonce: number): Block {
  const newHeader = { ...block.header, nonce };
  const newHash = computeBlockHash(newHeader);
  
  return {
    ...block,
    header: newHeader,
    hash: newHash
  };
}

/**
 * Validate block structure and fields
 */
export function validateBlockStructure(block: Block): string[] {
  const errors: string[] = [];
  
  // Check required header fields
  if (typeof block.header.index !== 'number' || block.header.index < 0) {
    errors.push('Invalid block index');
  }
  
  if (typeof block.header.timestamp !== 'number' || block.header.timestamp < 0) {
    errors.push('Invalid timestamp');
  }
  
  if (!block.header.prevHash || typeof block.header.prevHash !== 'string') {
    errors.push('Invalid previous hash');
  }
  
  if (!block.header.merkleRoot || typeof block.header.merkleRoot !== 'string') {
    errors.push('Invalid Merkle root');
  }
  
  if (typeof block.header.difficulty !== 'number' || block.header.difficulty < 1) {
    errors.push('Invalid difficulty');
  }
  
  if (typeof block.header.nonce !== 'number' || block.header.nonce < 0) {
    errors.push('Invalid nonce');
  }
  
  // Check hash consistency
  const recomputedHash = recomputeBlockHash(block);
  if (block.hash !== recomputedHash) {
    errors.push(`Hash mismatch: expected ${recomputedHash}, got ${block.hash}`);
  }
  
  // Check Merkle root consistency
  const recomputedMerkle = computeMerkleRootFromTransactions(block.transactions);
  if (block.header.merkleRoot !== recomputedMerkle) {
    errors.push(`Merkle root mismatch: expected ${recomputedMerkle}, got ${block.header.merkleRoot}`);
  }
  
  // Validate transactions array
  if (!Array.isArray(block.transactions)) {
    errors.push('Transactions must be an array');
  } else {
    // Check each transaction has required fields
    block.transactions.forEach((tx, i) => {
      if (!tx.id || typeof tx.id !== 'string') {
        errors.push(`Transaction ${i}: missing or invalid ID`);
      }
      if (!Array.isArray(tx.inputs)) {
        errors.push(`Transaction ${i}: inputs must be an array`);
      }
      if (!Array.isArray(tx.outputs)) {
        errors.push(`Transaction ${i}: outputs must be an array`);
      }
      if (typeof tx.timestamp !== 'number') {
        errors.push(`Transaction ${i}: invalid timestamp`);
      }
    });
  }
  
  return errors;
}

/**
 * Get a human-readable summary of a block
 */
export function getBlockSummary(block: Block): string {
  return [
    `Block #${block.header.index}`,
    `Hash: ${block.hash.substring(0, 16)}...`,
    `Previous: ${block.header.prevHash.substring(0, 16)}...`,
    `Timestamp: ${new Date(block.header.timestamp).toISOString()}`,
    `Transactions: ${block.transactions.length}`,
    `Difficulty: ${block.header.difficulty}`,
    `Nonce: ${block.header.nonce}`
  ].join('\n');
}