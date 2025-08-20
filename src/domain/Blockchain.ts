/**
 * Blockchain implementation with cryptographic linking and validation
 * Satisfies Requirement 2: Cryptographic Hashing & Chain Integrity (10 points)
 */

import { Block, ValidationError, Hash } from './Types';
import { createGenesisBlock, recomputeBlockHash, validateBlockStructure } from './Block';
import { computeMerkleRootFromTransactions } from './Merkle';

/**
 * Main Blockchain class that maintains the chain and validates integrity
 */
export class Blockchain {
  private blocks: Block[] = [];

  constructor() {
    // Initialize with genesis block
    const genesis = createGenesisBlock();
    this.blocks = [genesis];
  }

  /**
   * Get all blocks in the chain
   */
  getBlocks(): Block[] {
    return [...this.blocks];
  }

  /**
   * Get a specific block by index
   */
  getBlock(index: number): Block | undefined {
    return this.blocks[index];
  }

  /**
   * Get the latest block
   */
  getLatestBlock(): Block {
    return this.blocks[this.blocks.length - 1];
  }

  /**
   * Get blockchain length
   */
  getLength(): number {
    return this.blocks.length;
  }

  /**
   * Add a new block to the chain with full validation
   */
  addBlock(block: Block): { isValid: boolean; errors: ValidationError[] } {
    const errors = this.validateNewBlock(block);
    
    if (errors.length === 0) {
      this.blocks.push(block);
    }
    
    return {
      isValid: errors.length === 0,
      errors
    };
  }

  /**
   * Validate a new block before adding to chain
   */
  private validateNewBlock(block: Block): ValidationError[] {
    const errors: ValidationError[] = [];
    const latestBlock = this.getLatestBlock();

    // 1. Validate block structure
    const structureErrors = validateBlockStructure(block);
    if (structureErrors.length > 0) {
      structureErrors.forEach(err => {
        errors.push({
          type: 'INVALID_HASH',
          message: err,
          blockIndex: block.header.index
        });
      });
      return errors; // Don't continue if structure is invalid
    }

    // 2. Validate block index sequence
    if (block.header.index !== latestBlock.header.index + 1) {
      errors.push({
        type: 'INVALID_HASH',
        message: `Invalid block index: expected ${latestBlock.header.index + 1}, got ${block.header.index}`,
        blockIndex: block.header.index
      });
    }

    // 3. Validate previous hash linkage (CRITICAL for chain integrity)
    if (block.header.prevHash !== latestBlock.hash) {
      errors.push({
        type: 'INVALID_PREV_HASH',
        message: `Invalid previous hash: expected ${latestBlock.hash}, got ${block.header.prevHash}`,
        blockIndex: block.header.index
      });
    }

    // 4. Validate timestamp ordering
    if (block.header.timestamp < latestBlock.header.timestamp) {
      errors.push({
        type: 'INVALID_TIMESTAMP',
        message: `Block timestamp ${block.header.timestamp} is before previous block ${latestBlock.header.timestamp}`,
        blockIndex: block.header.index
      });
    }

    // 5. Validate Merkle root
    const expectedMerkle = computeMerkleRootFromTransactions(block.transactions);
    if (block.header.merkleRoot !== expectedMerkle) {
      errors.push({
        type: 'INVALID_MERKLE',
        message: `Invalid Merkle root: expected ${expectedMerkle}, got ${block.header.merkleRoot}`,
        blockIndex: block.header.index
      });
    }

    // 6. Validate block hash
    const expectedHash = recomputeBlockHash(block);
    if (block.hash !== expectedHash) {
      errors.push({
        type: 'INVALID_HASH',
        message: `Invalid block hash: expected ${expectedHash}, got ${block.hash}`,
        blockIndex: block.header.index
      });
    }

    return errors;
  }

  /**
   * Validate the entire blockchain for integrity
   * This is the KEY function for demonstrating immutability
   */
  validateChain(): ValidationError[] {
    const errors: ValidationError[] = [];

    for (let i = 0; i < this.blocks.length; i++) {
      const block = this.blocks[i];

      // 1. Validate block structure
      const structureErrors = validateBlockStructure(block);
      structureErrors.forEach(err => {
        errors.push({
          type: 'INVALID_HASH',
          message: `Block ${i}: ${err}`,
          blockIndex: i
        });
      });

      // 2. Validate chain linkage (except genesis)
      if (i > 0) {
        const prevBlock = this.blocks[i - 1];
        
        // Check previous hash linkage
        if (block.header.prevHash !== prevBlock.hash) {
          errors.push({
            type: 'INVALID_PREV_HASH',
            message: `Block ${i}: previous hash mismatch. Expected ${prevBlock.hash}, got ${block.header.prevHash}`,
            blockIndex: i
          });
        }

        // Check timestamp ordering
        if (block.header.timestamp < prevBlock.header.timestamp) {
          errors.push({
            type: 'INVALID_TIMESTAMP',
            message: `Block ${i}: timestamp ${block.header.timestamp} is before previous block timestamp ${prevBlock.header.timestamp}`,
            blockIndex: i
          });
        }
      }

      // 3. Validate Merkle root
      const expectedMerkle = computeMerkleRootFromTransactions(block.transactions);
      if (block.header.merkleRoot !== expectedMerkle) {
        errors.push({
          type: 'INVALID_MERKLE',
          message: `Block ${i}: Merkle root mismatch. Expected ${expectedMerkle}, got ${block.header.merkleRoot}`,
          blockIndex: i
        });
      }

      // 4. Validate block hash
      const expectedHash = recomputeBlockHash(block);
      if (block.hash !== expectedHash) {
        errors.push({
          type: 'INVALID_HASH',
          message: `Block ${i}: hash mismatch. Expected ${expectedHash}, got ${block.hash}`,
          blockIndex: i
        });
      }
    }

    return errors;
  }

  /**
   * Check if the blockchain is valid
   */
  isValid(): boolean {
    return this.validateChain().length === 0;
  }

  /**
   * Get chain summary for display
   */
  getChainSummary(): string {
    const summary = [
      `🔗 Blockchain Summary`,
      `📊 Length: ${this.blocks.length} blocks`,
      `🏁 Genesis: ${this.blocks[0].hash.substring(0, 16)}...`,
      `🔚 Latest: ${this.getLatestBlock().hash.substring(0, 16)}...`,
      `✅ Valid: ${this.isValid() ? 'Yes' : 'No'}`
    ];
    
    return summary.join('\n');
  }

  /**
   * DEMO: Simulate tampering with a block (for immutability demonstration)
   * This is critical for showing how tampering breaks the chain
   */
  tamperWithBlock(blockIndex: number, field: string, newValue: any): boolean {
    if (blockIndex >= this.blocks.length || blockIndex < 0) {
      return false;
    }

    const block = this.blocks[blockIndex];
    
    // Create a tampered copy
    const tamperedBlock = JSON.parse(JSON.stringify(block));
    
    // Apply tampering based on field path
    if (field.includes('.')) {
      const parts = field.split('.');
      let current = tamperedBlock;
      
      for (let i = 0; i < parts.length - 1; i++) {
        const part = parts[i];
        if (part.includes('[')) {
          const [arrayName, indexStr] = part.split('[');
          const index = parseInt(indexStr.replace(']', ''));
          current = current[arrayName][index];
        } else {
          current = current[part];
        }
      }
      
      const lastPart = parts[parts.length - 1];
      current[lastPart] = newValue;
    } else {
      (tamperedBlock as any)[field] = newValue;
    }

    // Replace the block (but don't update its hash - this simulates tampering)
    this.blocks[blockIndex] = tamperedBlock;
    
    return true;
  }

  /**
   * Replace blockchain data (for loading from persistence)
   */
  replaceChain(blocks: Block[]): ValidationError[] {
    if (blocks.length === 0) {
      return [{ type: 'INVALID_HASH', message: 'Cannot replace with empty chain' }];
    }

    // Temporarily replace chain for validation
    const originalBlocks = this.blocks;
    this.blocks = blocks;
    
    const errors = this.validateChain();
    
    if (errors.length > 0) {
      // Restore original chain if validation fails
      this.blocks = originalBlocks;
    }
    
    return errors;
  }

  /**
   * Export blockchain data (for persistence)
   */
  export(): Block[] {
    return this.getBlocks();
  }

  /**
   * Set blocks directly (used by GlobalOrdering for chain reorganization)
   */
  setBlocks(blocks: Block[]): void {
    this.blocks = [...blocks];
  }
}